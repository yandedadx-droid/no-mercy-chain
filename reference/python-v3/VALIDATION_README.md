# No Mercy 连锁版 v3 实验包

从同目录的《NoMercy-v3验证与平衡报告.md》开始。正文有可直接使用的规则、卡文、数据解释和八个附录。同一材料也在 report 下分章保存。

## 准备和开桌

实测解释器为 Python 3.12.14，NumPy 2.3.5，SciPy 1.17.0。以下命令从解压根目录运行。批量对局只需 CPU。

~~~bash
python -m pip install -r requirements.txt
python -m unittest discover -s candidate -p 'test_*.py' -q
python candidate/play_one.py --deck simple --seed 42
python candidate/play_one.py --deck simple --active-cap 2 --response-cap 5 --seed 42
python candidate/play_one.py --deck complex --coins aware --eye exchange --bei stake --seed 42
python candidate/play_one.py --deck simple --turn-limit 120 --at-limit draw --seed 42
~~~

默认使用修复版 v3、原眼背、原点数。终局打印 JSON，winner 为固定身份，从 0 数，turns 只计普通主动回合。table_outcome 单列约定和局，win_type 的 timeout 继续表示尚无自然胜者。--players 可选简洁 3–6、复杂 4–8。--points 可取 reference、六个单点或 contrast，完整选项见 --help。默认首家取 seed 对人数的余数，也可指定 --first-seat。纸测每一桌选定一种口径，整局沿用。

## 复查一项结论

|内容|从包根执行的命令或读取位置|
|---|---|
|候选与原版有界核验、标准发牌 +2 循环|分别运行 `python candidate/check_model.py --engine candidate --assert-clean` 和 `python candidate/check_model.py --engine original`；原版会记录预期差异。|
|320 局逐回合核账|进入 candidate，运行 `python -c "from test_turns import conservation_sample; print(conservation_sample(160))"`。|
|上传版独立复跑、旧权重轮座|`python candidate/replay_upload.py --games 1400`；`python candidate/weights_arena.py --seeds 360`。原版研究脚本取自 original，权重保留。|
|25 牌类自然与替换、四类模型|分别运行 `python candidate/rarity_analysis.py --engine fixed --games 12000 --pairs 450 --seed 980000` 和同命令的 `--engine uploaded`。读取已有样本重算报告用 `--report-only`。|
|原牌数值扰动；旧背水单独降主动帽与回应帽|`python candidate/tune_values.py --games 2000`；`python candidate/cap_factorial.py --games 1800`；`python candidate/cap_interaction.py`。|
|1／2／3 张份数|运行 `python candidate/copy_trials.py --version simple --n-seeds 3024`，再将 simple 换为 complex。每版五组，含共享对照。|
|两张卡重做的八组比较|运行 `python candidate/redesign_trials.py --version simple --policy heur --n-seeds 1600`。另外三组为 complex/heur/1600、simple/nn/800、complex/nn/800，只改这三个参数。|
|硬币双方轮座、单项拆分及新模型|`python candidate/coins_experiment.py --deals 480 --data-deals 480 --out data`。|
|观察信息、完整日志、模型评分|`python candidate/coin_visibility_check.py`；`python candidate/export_coin_decisions.py --verify-only`；`python candidate/coins_brier_ci.py`。重放生成全部决策用 `--full-log`。|

## 直接取数据

- data/coins_decisions_full.jsonl.gz 是全量带动作概率的训练数据。用 gzip 文本模式逐行读取 JSON。先按 split 取训练集，以 game_id、decision 排序；actor_id 可跨 7 换位保持一致。terminal 存放训练标签，模型输入用 observation 和当前候选。data/coins_decisions_manifest.json 保存核验结果。
- data/rarity_fixed_{simple,complex}_cards.csv 逐牌给出张数、实际持有率、绝对胜率及生存率、持有胜差与区间。同前缀的 paired.csv、models.csv、models_lift.csv 分别处理替换效应、绝对概率与有符号强度。uploaded 文件用于原实现对照。
- data/redesign_*.csv.gz、copies_*.csv.gz、tuning_*_per_game.csv.gz 均逐局保存，比较不同变体时按种子配对。data/coins_value_mlp.npz 是新训练的终局价值估计器；candidate/theta_best.npy 是上传包原有的动作打分权重，任务与结构不同。
- original 保留上传代码、输入说明及权重的原始字节。原 ZIP 的中文 MD 条目名按另行上传的同内容附件名修复。SHA256SUMS.txt 可从根目录用 `sha256sum -c SHA256SUMS.txt` 检查。SOURCE.json 保存原附件哈希。输入说明里对其他版本的建议仅作为研究材料。
