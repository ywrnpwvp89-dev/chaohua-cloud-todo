# chaohua-cloud-todo

超话随手记的公开分发点，只保留 App 必须公开读取的静态文件：

- `updates/macos-arm64.json`、`updates/macos-x86_64.json`、`updates/windows-x64.json`、`updates/android-universal.json` —— App 检查更新用，`downloadURL` 指向 UGREEN NAS 分享链接；
- `latest.json` —— 云待办批次数据，App 的「待办」页读取；
- `.nojekyll` —— 保持 Pages 原样发布。

不放在这里的东西：

- 安装包：在私有仓库 `chaohua-installers` 与 NAS `超话随手记/历史版本/`，用户下载走 UGREEN 或飞书文档；
- 管理页（发布云端待办）：在私有仓库 `chaohua-installers/admin/`，本地启动；
- 源码：仅本地。
