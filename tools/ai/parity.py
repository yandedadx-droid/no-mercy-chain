#!/usr/bin/env python3
from __future__ import annotations

import argparse
import gzip
import json
from pathlib import Path
import sys

import torch

sys.path.insert(0, str(Path(__file__).parent))
from train import INPUT_SIZE, load_model, resolve_paths


def records(path: Path):
    opener = gzip.open if path.suffix == '.gz' else open
    with opener(path, 'rt', encoding='utf-8') as stream:
        for line in stream:
            if line.strip():
                yield json.loads(line)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--data', required=True, type=Path)
    parser.add_argument('--weights', required=True, type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--groups', type=int, default=32)
    args = parser.parse_args()
    model = load_model(args.weights, torch.device('cpu')).eval()
    selected = []
    with torch.no_grad():
        paths = resolve_paths(str(args.data))
        for path in paths:
            for row in records(path):
                state = torch.tensor([row['state']], dtype=torch.float32)
                options = torch.tensor([row['options']], dtype=torch.float32)
                if state.shape[1] + options.shape[2] != INPUT_SIZE:
                    raise ValueError('feature dimension does not match model')
                logits, value_logit = model(state, options)
                selected.append({
                    'game': row['game'],
                    'requestId': row.get('requestId'),
                    'state': row['state'],
                    'options': row['options'],
                    'pythonLogits': logits[0].tolist(),
                    'pythonValueLogit': float(value_logit[0]),
                })
                if len(selected) >= args.groups:
                    break
            if len(selected) >= args.groups:
                break
    if not selected:
        raise ValueError('no decision records in parity data')
    result = {
        'weights': str(args.weights),
        'data': str(args.data),
        'device': 'cpu',
        'groupCount': len(selected),
        'candidateCount': sum(len(row['options']) for row in selected),
        'groups': selected,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, separators=(',', ':')), encoding='utf-8')
    print(json.dumps({key: result[key] for key in ('device', 'groupCount', 'candidateCount')}))


if __name__ == '__main__':
    main()
