# API基础工程

.NET10＋EF Core/Npgsql只读预览。接口：GET /api/health（进程状态）、/api/modules、/api/shops、/api/listings。后两者只读mart已发布视图，搜索/分页和计数采用同一RepeatableRead快照；缺失不补零，ID/金额保持精度。

只运行Development、监听127.0.0.1:5080，除health外要求本地代理密钥。密钥与yfn_reader连接放private/backend.local.json，由deploy/local/start.cjs prepare生成，前端Node开发代理附加密钥，不送浏览器。该模式不是多用户认证，禁止公网/共享主机发布；正式登录权限后续实现。

映射Infrastructure/WorkbenchDbContext.cs为keyless/no-tracking，不调用Migrate/EnsureCreated，不开放写入/采集入口。数据库业务结构只在database/migrations维护。启动/停止与端口见docs/DEVELOPMENT.md；后端数据失败不可回退到假数据。
