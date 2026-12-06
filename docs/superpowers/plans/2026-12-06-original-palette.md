# 原色配色修复实现计划

**目标：** 保留已存颜色，移除旧风格渲染与装饰补光。
**架构：** 修正 palette-upgrade 的偏好读取；原色场景禁用装饰补光，不调整实际灯光系统。
**技术栈：** React、Three.js、Node test。

- [x] 测试旧配色迁移及原色灯光数组，确认当前代码失败。
- [x] 修复偏好读取和五处装饰灯守卫，更新提示文案。
- [x] 运行回归和生产构建，检查差异。
- [x] 提供独立只读候选页，保留8101和用户数据。

验证：3 个新增用例先失败后通过；全量 686 项通过，构建成功。Chrome 实际确认候选为 visual-style-original，对照为 visual-style-cartoon；没有控制真实设备。18756/18757 共用 GET 快照，拒绝 POST（403），关闭预览自动旋转以便比对。

体验资源归属：C:/Users/ZT/.codex/.tmp/original-palette-20261206 下 candidate-dist 与 preview-server.mjs 为本次创建，保留到用户验收结束。8101 维持原版本。

## 8101 应用记录

用户已明确授权直接更新并保留原颜色与防漏光。前端构建4c6339f热更新成功，首页与候选构建一致，项目JSON前后完全一致，localhost:8101实际显示visual-style-original且控制台无error。容器StartedAt仍为2026-12-05T13:55:37.44670142Z，未重启。部署镜像ha3d-client:8101-original-palette-4c6339f已构建并写入Compose，运行容器仅热替换静态资源。回滚文件保留在docker-runtime-source/backups/original-palette-20261206。对照服务18756/18757已停止，任务目录删除此前被平台策略拒绝，不绕过该限制；保留目录C:/Users/ZT/.codex/.tmp/original-palette-20261206。
