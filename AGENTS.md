# 教材の作成・改訂を依頼されたとき

ひと問は基本的に初学者向けのアプリ。必要な用語・略語・仕組み・計算方法を既知と仮定せず、具体例と問題文の条件を結び付けて、解答へ至る過程を説明する。大問全体の解説でも、知識の名称や正答の要約だけで済ませない。

作業を始める前に、対象に応じた手順を読む。

ヒントを新規作成・追加・改稿・レビューするときは、全資格共通の [`docs/hint-authoring.md`](docs/hint-authoring.md) を読む。既存の公開教材も対象。初学者に必要な知識・手順を教え、答えを実質的に渡す場合は `revealsAnswer:true` とする。段数や定型文を一括適用せず、問題ごとに点検する。

- 診断専用の派生問題：[`docs/diagnostic-authoring.md`](docs/diagnostic-authoring.md)。冒頭の「作問依頼を受けたときの確認事項」と「問題文は原問に寄せる」を必ず参照する。
- 資格・問題集の追加や共通教材の形式：[`docs/content-authoring.md`](docs/content-authoring.md)。先に土台・受け入れ仕様を整え、その仕様に合わせて各問題をdraftで作る。既存の土台は再利用し、形式チェック・内容の独立レビュー・公開を区別する。
- 応用情報・科目Bの小問の答え合わせ・解説：[`docs/ap-b-answer-feedback-standard.md`](docs/ap-b-answer-feedback-standard.md)。着手とレビューのたびに指定された承認済みの手本を読み、説明の深さを確認する。
- 原本画像の文字起こし・数式表示：[`docs/transcription-authoring.md`](docs/transcription-authoring.md)。既存の切り出し画像を使い、原文と強調を保持する。確認済み進捗から再開し、別担当レビューと教材・図のハッシュ照合が通った問題だけ反映する。

派生問題の目的は、数値や正答位置の暗記による回答を避け、原問が問う理解を確かめること。原問の語調・説明量・問い方・選択肢構成を尊重し、変更を必要な数値・対象・入力・場面に絞る。解法や用語の補足は解説へ置く。

初学者が前提知識を持たない場合のヒント点検は [`docs/hint-foundations-audit.md`](docs/hint-foundations-audit.md) と [`work/ap/hint-foundations/README.md`](work/ap/hint-foundations/README.md) を使う。一つの点検PRへ予約・得点・原文引用・不足する説明を追記し、候補抽出と改稿を分ける。既存の内容承認を、この観点の点検済みへ読み替えない。

AP科目Aの既存800問のヒント・解説改訂は [`docs/ap-a-content-upgrade.md`](docs/ap-a-content-upgrade.md) の担当分割・納品・独立レビュー・統合手順を使う。担当の組以外や公開用年度別教材へ直接書き込まない。

着手前に既存の進捗・草稿・確認記録を読み、重複作成を避ける。人数・並列度・公開範囲はその依頼の指示に従う。実際に行った作成・確認の方法を正確に記録し、未確認を完成扱いにしない。

# 画面・導線を変更するとき

先に [`docs/design-system.md`](docs/design-system.md) を読む。ユーザーが調整してきた科目Aの現行画面を基準に、配色・ボタンの役割・余白・文字倍率・情報の順序を共通化する。[共通部品の使い分け](docs/design-system.md#共通部品の使い分け)に従い、選択肢は `src/ui/choice-group.js`、開始・中断・AI・回答操作は `src/ui/study-controls.js`、問題と結果の枠は `src/ui/study-panels.js` を使う。別形式の問題に似た部品を作り直さず、旧モックの説明や削除済みの補足を復活させない。科目Aと対象画面を320／390px・PCで比較し、入力・再開・解説の開示条件を保持したことを確認する。
