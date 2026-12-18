# JMGLink HA 3D Home Custom Wiki

这是 JMGLink HA 3D Home 的家居可视化应用，支持独立 Docker 和 Home Assistant Add-on 两种部署方式。

当前稳定版本：**v0.1.5.51**。安装与升级只需拉取已发布镜像。

稳定版（0.1.5.51）：修复 MCP 变更计划额度耗尽：只统计未过期的待执行计划和正在执行的计划，历史记录继续保留。 200 条上限仍按客户端计算；共用权限模式共享额度。已过期的草稿及已结束的计划不再占用名额。不会自动删除记录，不改变现有查询、幂等或回滚机制。

参见[数据备份与升级](数据备份与升级.md)。

## 主要功能

- 设备按 Home Assistant 房间筛选。
- 柜类家具可编辑外轮廓、柜门面和数量，并可绑定水平基准面设置相对偏移。
- 连续多段墙体自动拉直。
- 修复 Home Assistant Ingress 项目 JSON 导出。

## 导航

- [功能与使用](功能与使用.md)
- [Docker 零基础部署](Docker零基础部署.md)
- [Home Assistant Add-on 零基础部署](Home-Assistant-Add-on零基础部署.md)
- [数据备份与升级](数据备份与升级.md)
- [常见问题](常见问题.md)
