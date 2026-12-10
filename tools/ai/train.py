#!/usr/bin/env python3
from __future__ import annotations

import argparse
import copy
import glob
import gzip
import hashlib
import json
import math
import os
from pathlib import Path
import sys
import tempfile
from typing import Any, Iterator

import torch
from torch import nn

STATE_SIZE = 90
OPTION_SIZE = 95
HIDDEN_SIZE = 128
BLOCKS = 2
INPUT_SIZE = STATE_SIZE + OPTION_SIZE
EXPORT_DECIMALS = 6
ARCHITECTURE = 'dual-encoder-2xGELU-LayerNorm-policy-value'
ARCHITECTURE_VERSION = 2


def positive_int(value: str) -> int:
    try:
        parsed = int(value)
    except ValueError as error:
        raise argparse.ArgumentTypeError('expected a positive integer') from error
    if parsed <= 0:
        raise argparse.ArgumentTypeError('must be a positive integer')
    return parsed


def records(path: Path) -> Iterator[dict[str, Any]]:
    opener = gzip.open if path.suffix == '.gz' else open
    with opener(path, 'rt', encoding='utf-8') as stream:
        for line_number, line in enumerate(stream, 1):
            if line.strip():
                try:
                    row = json.loads(line)
                    if not isinstance(row, dict):
                        raise ValueError('record must be an object')
                    required = {'game', 'state', 'options', 'visits', 'value'}
                    missing = sorted(required.difference(row))
                    if missing:
                        raise ValueError('missing required fields: ' + ','.join(missing))
                    game = row['game']
                    if isinstance(game, bool) or not isinstance(game, (int, float)) or not math.isfinite(float(game)):
                        raise ValueError('game must be a finite integer')
                    if int(game) != game:
                        raise ValueError('game must be a finite integer')
                    state = row['state']
                    options = row['options']
                    visits = row['visits']
                    if not isinstance(state, list) or len(state) != STATE_SIZE:
                        raise ValueError('invalid state length')
                    if not isinstance(options, list) or not options or not isinstance(visits, list) or len(options) != len(visits):
                        raise ValueError('options and visits must have the same non-zero length')
                    if any(not isinstance(option, list) or len(option) != OPTION_SIZE for option in options):
                        raise ValueError('invalid option length')
                    if any(not isinstance(value, (int, float)) or not math.isfinite(float(value)) for value in state):
                        raise ValueError('state contains a non-finite value')
                    if any(not isinstance(value, (int, float)) or not math.isfinite(float(value))
                           for option in options for value in option):
                        raise ValueError('options contain a non-finite value')
                    if any(isinstance(value, bool) or not isinstance(value, (int, float)) or
                           not math.isfinite(float(value)) or float(value) < 0 for value in visits):
                        raise ValueError('visits must be finite, non-negative, and non-zero')
                    if sum(float(value) for value in visits) <= 0:
                        raise ValueError('visits must be finite, non-negative, and non-zero')
                    value = row['value']
                    if isinstance(value, bool):
                        raise ValueError('value must be a finite number in [0, 1]')
                    value = float(value)
                    if not math.isfinite(value) or value < 0 or value > 1:
                        raise ValueError('value must be a finite number in [0, 1]')
                except (TypeError, ValueError, json.JSONDecodeError) as error:
                    raise ValueError(f'{path}:{line_number}: invalid decision record: {error}') from error
                yield row


def resolve_paths(value: str) -> list[Path]:
    direct = Path(value)
    if direct.is_dir():
        manifest_path = direct / 'manifest.json'
        if not manifest_path.exists():
            raise ValueError('data directory requires manifest.json')
        manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
        if manifest.get('complete') is not True:
            raise ValueError('refusing an incomplete data manifest: ' + str(manifest_path))
        shards = [direct / str(item['file'] if isinstance(item, dict) else item)
                  for item in manifest.get('shards', [])]
        if not shards or any(not shard.exists() for shard in shards):
            raise ValueError('data manifest has missing shards: ' + str(manifest_path))
        return shards
    matches = [Path(item) for item in sorted(glob.glob(value))]
    if not matches:
        raise ValueError('data path did not match any file: ' + value)
    return matches


def paths_records(paths: list[Path]) -> Iterator[dict[str, Any]]:
    for path in paths:
        yield from records(path)


def collect_games(paths: list[Path]) -> list[int]:
    return sorted({int(row['game']) for row in paths_records(paths)})


def split_games(game_list: list[int]) -> tuple[set[int], set[int]]:
    train = {game for game in game_list
             if int(hashlib.sha256(str(game).encode()).hexdigest(), 16) % 5 != 0}
    test = set(game_list) - train
    if not train or not test:
        raise ValueError('stable game hash split produced an empty train or validation set')
    return train, test


def select_device(requested: str) -> torch.device:
    if requested == 'cpu':
        return torch.device('cpu')
    if requested == 'mps':
        if not torch.backends.mps.is_available():
            raise RuntimeError('MPS requested but torch.backends.mps.is_available() is false')
        return torch.device('mps')
    return torch.device('mps' if torch.backends.mps.is_available() else 'cpu')


class Block(nn.Module):
    def __init__(self, inputs: int, outputs: int):
        super().__init__()
        self.linear = nn.Linear(inputs, outputs)
        self.norm = nn.LayerNorm(outputs)
        self.activation = nn.GELU(approximate='tanh')

    def forward(self, value: torch.Tensor) -> torch.Tensor:
        return self.activation(self.norm(self.linear(value)))


class PolicyValue(nn.Module):
    def __init__(self):
        super().__init__()
        self.state_blocks = nn.ModuleList([
            Block(STATE_SIZE if index == 0 else HIDDEN_SIZE, HIDDEN_SIZE) for index in range(BLOCKS)
        ])
        self.option_blocks = nn.ModuleList([
            Block(OPTION_SIZE if index == 0 else HIDDEN_SIZE, HIDDEN_SIZE) for index in range(BLOCKS)
        ])
        self.fusion = Block(HIDDEN_SIZE * 2, HIDDEN_SIZE)
        self.policy = nn.Linear(HIDDEN_SIZE, 1)
        self.value = nn.Linear(HIDDEN_SIZE, 1)

    def forward(self, state: torch.Tensor, options: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        state_embedding = state
        for layer in self.state_blocks:
            state_embedding = layer(state_embedding)
        option_shape = options.shape
        option_embedding = options.reshape(-1, OPTION_SIZE)
        for layer in self.option_blocks:
            option_embedding = layer(option_embedding)
        option_embedding = option_embedding.reshape(option_shape[0], option_shape[1], HIDDEN_SIZE)
        combined = torch.cat([
            state_embedding.unsqueeze(1).expand_as(option_embedding), option_embedding,
        ], dim=-1)
        fused = self.fusion(combined)
        return self.policy(fused).squeeze(-1), self.value(state_embedding).squeeze(-1)


def batch(records_to_batch: list[dict[str, Any]], device: torch.device) -> tuple[torch.Tensor, ...]:
    width = max(len(row['options']) for row in records_to_batch)
    states = torch.tensor([row['state'] for row in records_to_batch], dtype=torch.float32)
    options = torch.zeros((len(records_to_batch), width, OPTION_SIZE), dtype=torch.float32)
    visits = torch.zeros((len(records_to_batch), width), dtype=torch.float32)
    legal = torch.zeros((len(records_to_batch), width), dtype=torch.bool)
    values = torch.tensor([float(row['value']) for row in records_to_batch], dtype=torch.float32)
    for index, row in enumerate(records_to_batch):
        count = len(row['options'])
        options[index, :count] = torch.tensor(row['options'], dtype=torch.float32)
        target = torch.tensor(row['visits'], dtype=torch.float32)
        visits[index, :count] = target / target.sum().clamp_min(1e-6)
        legal[index, :count] = True
    return (states.to(device), options.to(device), visits.to(device), legal.to(device), values.to(device))


def batches(paths: list[Path], allowed: set[int], device: torch.device, size: int = 64):
    buckets: dict[int, list[dict[str, Any]]] = {}
    for row in paths_records(paths):
        if int(row['game']) not in allowed:
            continue
        key = min(len(row['options']) // 8, 16)
        bucket = buckets.setdefault(key, [])
        bucket.append(row)
        if len(bucket) >= size:
            yield bucket[:]
            del bucket[:]
    for bucket in buckets.values():
        if bucket:
            yield bucket


def masked_losses(model: PolicyValue, data: tuple[torch.Tensor, ...]) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    states, options, target_policy, legal, target_value = data
    policy_logits, value_logits = model(states, options)
    return losses_from_outputs(policy_logits, value_logits, target_policy, legal, target_value)


def losses_from_outputs(policy_logits: torch.Tensor, value_logits: torch.Tensor,
                        target_policy: torch.Tensor, legal: torch.Tensor,
                        target_value: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    masked = policy_logits.masked_fill(~legal, -1e9)
    log_policy = masked.log_softmax(dim=1)
    policy_loss = -(target_policy * log_policy).sum(dim=1).mean()
    value_loss = nn.functional.binary_cross_entropy_with_logits(value_logits, target_value)
    return policy_loss + 0.25 * value_loss, policy_loss, value_loss


@torch.no_grad()
def evaluate(model: PolicyValue, paths: list[Path], allowed: set[int], device: torch.device) -> dict[str, float]:
    policy_total = value_total = count = correct = 0
    model.eval()
    for group in batches(paths, allowed, device):
        data = batch(group, device)
        states, options, target, legal, target_value = data
        logits, value_logits = model(states, options)
        _, policy_loss, value_loss = losses_from_outputs(logits, value_logits, target, legal, target_value)
        predicted = logits.masked_fill(~legal, -1e9).argmax(dim=1)
        expected = target.argmax(dim=1)
        count += len(group)
        correct += int((predicted == expected).sum())
        policy_total += float(policy_loss) * len(group)
        value_total += float(value_loss) * len(group)
    model.train()
    result = {
        'groups': count,
        'top1': correct / max(1, count),
        'policyLoss': policy_total / max(1, count),
        'valueLoss': value_total / max(1, count),
    }
    if not all(math.isfinite(float(value)) for key, value in result.items() if key != 'groups'):
        raise FloatingPointError('non-finite evaluation metric')
    return result


def rounded_tensor(value: torch.Tensor) -> Any:
    rounded = torch.round(value.detach().to('cpu').to(torch.float64), decimals=EXPORT_DECIMALS)
    return rounded.tolist()


def rounded_scalar(value: torch.Tensor) -> float:
    return float(torch.round(value.detach().to('cpu').to(torch.float64), decimals=EXPORT_DECIMALS).item())


def atomic_write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary: str | None = None
    try:
        descriptor, temporary = tempfile.mkstemp(prefix=f'.{path.name}.', suffix='.tmp', dir=path.parent)
        with os.fdopen(descriptor, 'w', encoding='utf-8') as stream:
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temporary, path)
        temporary = None
    finally:
        if temporary is not None:
            try:
                os.unlink(temporary)
            except FileNotFoundError:
                pass


def export(model: PolicyValue, output: Path, metadata: dict[str, Any]) -> None:
    def layer_payload(layer: Block) -> dict[str, Any]:
        return {
            'weights': rounded_tensor(layer.linear.weight),
            'bias': rounded_tensor(layer.linear.bias),
            'normWeight': rounded_tensor(layer.norm.weight),
            'normBias': rounded_tensor(layer.norm.bias),
        }
    payload = {
        'version': 2, 'stateSize': STATE_SIZE, 'optionSize': OPTION_SIZE,
        'hiddenSize': HIDDEN_SIZE, 'stateLayers': [layer_payload(layer) for layer in model.state_blocks],
        'optionLayers': [layer_payload(layer) for layer in model.option_blocks],
        'fusion': layer_payload(model.fusion),
        'policy': {
            'weights': rounded_tensor(model.policy.weight[0]),
            'bias': rounded_scalar(model.policy.bias[0]),
        },
        'value': {
            'weights': rounded_tensor(model.value.weight[0]),
            'bias': rounded_scalar(model.value.bias[0]),
        },
        'metadata': metadata,
    }
    atomic_write(output, json.dumps(payload, separators=(',', ':')))


def parameter_count(model: PolicyValue) -> int:
    return sum(parameter.numel() for parameter in model.parameters())


def load_checkpoint(path: Path) -> tuple[PolicyValue, dict[str, Any]]:
    if not path.exists():
        raise ValueError('checkpoint does not exist: ' + str(path))
    payload = torch.load(path, map_location='cpu', weights_only=False)
    if not isinstance(payload, dict) or 'model' not in payload:
        raise ValueError('checkpoint has no model state: ' + str(path))
    model = PolicyValue().to(torch.device('cpu'))
    try:
        model.load_state_dict(payload['model'], strict=True)
    except (RuntimeError, TypeError) as error:
        raise ValueError('checkpoint architecture does not match ' + ARCHITECTURE) from error
    metrics = payload.get('metrics', {})
    if not isinstance(metrics, dict):
        raise ValueError('checkpoint metrics must be an object')
    return model, metrics


def checkpoint_path(value: str, directory: Path) -> Path:
    return directory / 'best.pt' if value.upper() == 'BEST' else Path(value)


def export_checkpoint(value: str, directory: Path, output: Path) -> None:
    source = checkpoint_path(value, directory)
    model, metrics = load_checkpoint(source)
    metadata = {
        'trainer': 'tools/ai/train.py', 'source': 'checkpoint-export',
        'checkpoint': str(source), 'architecture': ARCHITECTURE,
        'architectureVersion': ARCHITECTURE_VERSION, 'hiddenSize': HIDDEN_SIZE,
        'exportDecimals': EXPORT_DECIMALS, 'parameterCount': parameter_count(model),
        'checkpointMetrics': metrics,
    }
    export(model, output, metadata)
    print(json.dumps({'output': str(output), 'checkpoint': str(source),
                      'architecture': ARCHITECTURE, 'parameterCount': parameter_count(model),
                      'bytes': output.stat().st_size}))


def load_model(path: Path | str, device: torch.device) -> PolicyValue:
    payload = json.loads(Path(path).read_text(encoding='utf-8'))
    model = PolicyValue().to(device)
    def load_layer(layer: Block, value: dict[str, Any]) -> None:
        layer.linear.weight.data.copy_(torch.tensor(value['weights'], dtype=torch.float32, device=device))
        layer.linear.bias.data.copy_(torch.tensor(value['bias'], dtype=torch.float32, device=device))
        layer.norm.weight.data.copy_(torch.tensor(value['normWeight'], dtype=torch.float32, device=device))
        layer.norm.bias.data.copy_(torch.tensor(value['normBias'], dtype=torch.float32, device=device))
    for layer, value in zip(model.state_blocks, payload['stateLayers']):
        load_layer(layer, value)
    for layer, value in zip(model.option_blocks, payload['optionLayers']):
        load_layer(layer, value)
    load_layer(model.fusion, payload['fusion'])
    model.policy.weight.data.copy_(torch.tensor([payload['policy']['weights']], dtype=torch.float32, device=device))
    model.policy.bias.data.copy_(torch.tensor([payload['policy']['bias']], dtype=torch.float32, device=device))
    model.value.weight.data.copy_(torch.tensor([payload['value']['weights']], dtype=torch.float32, device=device))
    model.value.bias.data.copy_(torch.tensor([payload['value']['bias']], dtype=torch.float32, device=device))
    return model


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--teacher-data', '--data', dest='teacher_data')
    parser.add_argument('--policy-data', action='append', default=[])
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--export-checkpoint', metavar='PATH|BEST')
    parser.add_argument('--metrics', type=Path, default=Path('tools/ai/runs/model-metrics.json'))
    parser.add_argument('--checkpoint-dir', type=Path, default=Path('tools/ai/runs/checkpoints'))
    parser.add_argument('--init-weights', type=Path)
    parser.add_argument('--device', choices=['auto', 'mps', 'cpu'], default='auto')
    parser.add_argument('--epochs', type=positive_int, default=12)
    parser.add_argument('--patience', type=positive_int, default=3)
    parser.add_argument('--seed', type=int, default=20261210)
    args = parser.parse_args()
    if args.export_checkpoint:
        export_checkpoint(args.export_checkpoint, args.checkpoint_dir, args.output)
        return
    if not args.teacher_data:
        parser.error('--teacher-data is required unless --export-checkpoint is used')
    torch.manual_seed(args.seed)
    torch.set_num_threads(1)
    device = select_device(args.device)
    data_paths = resolve_paths(args.teacher_data)
    for value in args.policy_data:
        data_paths.extend(resolve_paths(value))
    game_list = collect_games(data_paths)
    if len(game_list) < 2:
        raise ValueError('at least two complete games are required')
    train_games, test_games = split_games(game_list)
    model = load_model(args.init_weights, device) if args.init_weights else PolicyValue().to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.001, weight_decay=1e-5)
    best_state, best_metric, stale, metrics = None, float('inf'), 0, []
    best_checkpoint = args.checkpoint_dir / 'best.pt'
    interrupted = False
    try:
        for epoch in range(args.epochs):
            model.train()
            total = count = 0
            for group in batches(data_paths, train_games, device):
                loss, policy_loss, value_loss = masked_losses(model, batch(group, device))
                if not all(torch.isfinite(value).item() for value in (loss, policy_loss, value_loss)):
                    raise FloatingPointError('non-finite training loss')
                optimizer.zero_grad()
                loss.backward()
                nn.utils.clip_grad_norm_(model.parameters(), 1.0)
                optimizer.step()
                total += float(loss.detach()) * len(group)
                count += len(group)
            validation = evaluate(model, data_paths, test_games, device)
            row = {'epoch': epoch + 1, 'trainLoss': total / max(1, count), **validation}
            metrics.append(row)
            args.checkpoint_dir.mkdir(parents=True, exist_ok=True)
            torch.save({'model': model.state_dict(), 'metrics': row}, args.checkpoint_dir / f'epoch-{epoch + 1:03d}.pt')
            metric = validation['policyLoss'] + 0.25 * validation['valueLoss']
            if metric < best_metric - 1e-5:
                best_metric, best_state, stale = metric, copy.deepcopy(model.state_dict()), 0
                torch.save({'model': best_state, 'metrics': row}, best_checkpoint)
            else:
                stale += 1
                if stale >= args.patience:
                    break
    except KeyboardInterrupt:
        interrupted = True
        if best_state is None:
            raise
        print('interrupted, rolling back to this run\'s best state', file=sys.stderr)
        model.load_state_dict(best_state)
    if best_state is not None:
        model.load_state_dict(best_state)
    final_train = evaluate(model, data_paths, train_games, device)
    final_test = evaluate(model, data_paths, test_games, device)
    metadata = {
        'trainer': 'tools/ai/train.py', 'device': str(device), 'seed': args.seed,
        'architecture': ARCHITECTURE, 'architectureVersion': ARCHITECTURE_VERSION,
        'hiddenSize': HIDDEN_SIZE,
        'exportDecimals': EXPORT_DECIMALS,
        'teacherGames': len(game_list), 'trainGames': len(train_games), 'testGames': len(test_games),
        'parameterCount': parameter_count(model),
        'epochsRequested': args.epochs, 'metrics': metrics, 'finalTrain': final_train, 'finalTest': final_test,
        'earlyStopped': len(metrics) < args.epochs and not interrupted,
        'interrupted': interrupted, 'bestCheckpoint': str(best_checkpoint),
    }
    export(model, args.output, metadata)
    args.metrics.parent.mkdir(parents=True, exist_ok=True)
    atomic_write(args.metrics, json.dumps(metadata, separators=(',', ':')))
    print(json.dumps(metadata))


if __name__ == '__main__':
    main()
