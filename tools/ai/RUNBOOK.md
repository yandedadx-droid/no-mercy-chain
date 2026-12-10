# M4 本地训练与强度验收

从 T-022 工作树根目录，在同一个 zsh / bash 会话中依次执行。以下生产批次使用互不重叠的种子。每次重新训练选用新的运行目录，便于对照模型、数据和结果。

## 1　确认环境

```sh
set -e
set -o pipefail
RUN="repair1-$(date +%Y%m%d-%H%M%S)"
PY=tools/ai/.venv/bin/python
DATA="tools/ai/data/$RUN"
OUT="tools/ai/runs/$RUN"
mkdir -p "$DATA" "$OUT"
node --version
"$PY" -Bc 'import torch; print(torch.__version__, torch.backends.mps.is_built(), torch.backends.mps.is_available()); assert torch.backends.mps.is_available()'
df -h .
```

GPU 训练会话的最后一个布尔值应为 True。当前沙箱可用 CPU 运行小批次，正式采集和训练由 Claude 在沙箱外执行。保留 Node 项目已安装的依赖与已有 PyTorch 虚拟环境。

## 2　采集高手自对弈

```sh
node --import tsx scripts/ai-selfplay.ts --games 12000 --players 3,4,5,6 \
  --workers 4 --seed 15000000 --policy search --output "$DATA/teacher" | tee "$OUT/teacher.json"
"$PY" -Bc 'import json,sys; m=json.load(open(sys.argv[1])); assert m["complete"] and m["games"]==12000 and len(m["shards"])==4 and sum(s["nonuniform"] for s in m["shards"])>0; print(m["decisions"], m["visits"], m["seconds"])' "$DATA/teacher/manifest.json"
```

子进程各自完成连续、不重叠的种子段。人数按全局局号轮换。每条记录含玩家自己的局面特征、当前合法选项、与选项同序的真实搜索访问数及这名玩家最终是否获胜。强制决定、战术直出或搜索未完成任何访问的请求不进入策略训练。完整分片关闭后才原子写入 manifest。中断的批次保留在原目录供检查，重新采集时使用新目录。

本机实测冻结后的高手在 4 进程下生成 200 局耗时 47.02 秒。按相同吞吐线性估计，12,000 局约 47 分钟；实际时长随主机负载、对局长度和触发超时的次数变化。采集不调用 PyTorch/MPS。

## 3　首轮策略与价值训练

```sh
"$PY" -B tools/ai/train.py --device auto --teacher-data "$DATA/teacher" \
  --epochs 20 --patience 4 --seed 20261210 --checkpoint-dir "$OUT/first-checkpoints" \
  --metrics "$OUT/first-metrics.json" --output "$OUT/first.json"
```

每个 batch 内按各决策的真实合法选项掩码做 softmax。策略目标为 visits 在本决策内的分布，价值目标为同一名玩家的终局胜负。核对 metrics 中的 device 为 mps、训练和验证均有决策、两头损失为有限数值，检查点目录和 first.json 均存在。

## 4　再用模型引导搜索，生成改进目标

```sh
node --import tsx scripts/ai-selfplay.ts --games 6000 --players 3,4,5,6 \
  --workers 4 --seed 16000000 --policy guided --weights "$OUT/first.json" \
  --output "$DATA/guided" | tee "$OUT/guided.json"
"$PY" -Bc 'import hashlib,json,sys; m=json.load(open(sys.argv[1])); h=hashlib.sha256(open(sys.argv[2],"rb").read()).hexdigest(); assert m["games"]==6000 and m["weightsSHA256"]==h and m["visits"]>0; print(m["decisions"], h)' "$DATA/guided/manifest.json" "$OUT/first.json"
"$PY" -B tools/ai/train.py --device auto --teacher-data "$DATA/teacher" \
  --policy-data "$DATA/guided" --init-weights "$OUT/first.json" \
  --epochs 12 --patience 3 --seed 20261210 --checkpoint-dir "$OUT/second-checkpoints" \
  --metrics "$OUT/second-metrics.json" --output "$OUT/candidate.json"
```

冻结版在 2 进程下采集 32 局 guided 实测 3.06 秒，按该吞吐估算 6,000 局约 10 分钟；4 进程的实际时间以 manifest 为准。沙箱外 GPU 的训练时长未测。guided 分片必须记录 first.json 的 SHA-256。第二轮从该模型热启动，保留第一批教师决策，加入新一轮访问分布与胜负。训练命令的 `--output` 同时导出最佳留出轮次的浏览器权重。

从已保存的最佳检查点可以单独再导出一次，无需重训。下面用重新导出的权重参赛，并验证它与第二轮自动导出的每层参数完全相同。两份 JSON 含有各自的导出记录。

```sh
"$PY" -B tools/ai/train.py --export-checkpoint BEST --checkpoint-dir "$OUT/second-checkpoints" \
  --output "$OUT/exported.json"
"$PY" -Bc 'import json,sys; a,b=[json.load(open(p)) for p in sys.argv[1:]]; a.pop("metadata"); b.pop("metadata"); assert a==b; print("policy/value weights match")' "$OUT/candidate.json" "$OUT/exported.json"
```

## 5　对照两个实现并检验强度

```sh
"$PY" -B tools/ai/parity.py --data "$DATA/guided/part-0000000.jsonl.gz" --weights "$OUT/exported.json" \
  --groups 32 --output "$OUT/parity-python.json"
node --import tsx scripts/ai-model-parity.ts --expected "$OUT/parity-python.json" \
  --output "$OUT/parity-ts.json"
"$PY" -Bc 'import json,os,sys; p=sys.argv[1]; m=json.load(open(p))["metadata"]; print(os.path.getsize(p), m["parameterCount"]); assert os.path.getsize(p)<=2000000 and m["parameterCount"]<=300000' "$OUT/exported.json"
node --import tsx scripts/ai-tournament.ts --deals 500 --workers 4 --seed 19000000 \
  --weights "$OUT/exported.json" | tee "$OUT/adjacent.jsonl"
"$PY" -B - "$OUT/adjacent.jsonl" <<'PYTHON'
import json, sys
with open(sys.argv[1]) as stream:
    results = {r["right"]: r for r in map(json.loads, stream)}
for level, threshold in [("standard", 0.5), ("expert", 0.58), ("master", 0.55)]:
    r = results[level]
    print(level, r["rightWins"], r["games"], r["draws"], r["rightRate"], r["rightWilson95"])
    assert r["deals"] >= 500 and r["games"] == 2 * r["deals"]
    assert r["rightRate"] >= threshold and r["rightWilson95"][0] > 0.5
PYTHON
```

数值对照必须同时通过策略和价值头的误差阈值，权重文件至多 2,000,000 字节。循环赛默认输出三组相邻难度。每副牌打两局，交换双方全部座位；全桌四人独立争胜。Wilson 分母为有一方独胜的局数，跨难度并列另计 draws，配对标准误以整副牌为单位。生产赛种子独立于采集、开发和本轮 CPU 结果。若保留集用于选模型，下一次最终验收需换一段新种子。

## 6　部署与工程检查

达到第 5 步的强度和数值判据后，由 Claude 执行。

```sh
cp "$OUT/exported.json" src/ai/model/weights.json
shasum -a 256 "$OUT/exported.json" src/ai/model/weights.json
npm run typecheck
npm run lint
npm test
npm run build
node --import tsx scripts/ai-benchmark.ts --games 32 --seed 19100000 | tee "$OUT/benchmark.json"
node --import tsx scripts/ai-worker-benchmark.ts --samples 64 --seed 19110000 | tee "$OUT/worker.json"
for level in beginner standard expert master; do
  for players in 3 4 5 6; do
    npm run --silent sim -- --policy "$level" --players "$players" --games 200 --seed 19200000 \
      > "$OUT/fun-$level-$players.json"
  done
done
```

两份 SHA-256 应一致。各工程检查退出 0；检查独立基准的高手 P95 ≤150 ms、纯网络推理 P95 ≤5 ms 和建议 P95 ≤50 ms。每个同档同人数的模拟应有 200 条 `fun.byGame`，内含连锁、斩杀、传说、硬币、数字效果、普通回合与领先者变更。

## 玩家建议接入

同步调用 `advise(view, request)` 可立即得到模型推荐。界面的搜索按钮使用 `await advise(view, request, {method: 'search', budgetMs: 50})`。请求传入当前玩家视图与该玩家的合法选项。返回后按 request.id 确认仍是原决策再显示，防止玩家已出牌或已重开时展示上一次建议。T-021 的 app 入口由集成负责人接线。在 Node 运行的 worker 基准会从 Vite 产物加载实际 Worker，并用 worker_threads 提供消息通道。
