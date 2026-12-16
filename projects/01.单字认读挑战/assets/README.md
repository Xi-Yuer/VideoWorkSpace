# 素材与来源

- 暗金书卷和浅色水墨的 preview.png 及小山芝士品牌图来自同一工作区的 word-dictation 项目，按用户要求在本系列复用。背景为原项目 imagegen 生成的主题图。每套主题的 prompt.txt 保存原始提示词，未来生成云端背景也读取该文件。参考截图仅用于理解玩法，未提取其中的标识、人物或平台界面。
- 汉字笔画通过 npm 读取 [Hanzi Writer Data](https://github.com/chanind/hanzi-writer-data)，上游为 Make Me a Hanzi 和文鼎字库。保留 [Arphic Public License](ARPHICPL.TXT)。该数据与 Hanzi Writer 程序使用不同的许可。
- 中文采用 Noto Serif SC，拉丁字母采用 EB Garamond，字体随 npm 包本地加载。许可证分别位于 node_modules/@fontsource/noto-serif-sc/LICENSE 和 node_modules/@fontsource/eb-garamond/LICENSE。
- 离线样片的语音来自 macOS Tingting，仅用于预览。计时点音由程序合成。正式制作时核对所选平台的声音、图片和发布授权。
- 内容审核可参考教育部[《通用规范汉字笔顺规范》](https://hudong.moe.gov.cn/jyb_xwfb/moe_2082/siju/yywzxxgls/ztzl_yywzgfbz/202103/t20210318_520473.html)。自动加载笔画只验证数据结构完整。
