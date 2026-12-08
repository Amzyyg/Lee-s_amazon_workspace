import { allowedTools, domain, loadConfig, SafeError } from './config.mjs';

try {
  const args = process.argv.slice(2);
  if (args.some(arg => !['--offline', '--check-config'].includes(arg))) {
    throw new SafeError('启动器不接受自定义工具、域名或其他参数。');
  }
  const offline = args.includes('--offline');
  const config = offline
    ? { appId: 'cli_offlinecheck', appSecret: 'offline-test-not-a-real-secret' }
    : await loadConfig();
  if (args.includes('--check-config')) {
    process.stderr.write('私有配置格式检查通过；尚未测试飞书认证。\n');
    process.exit(0);
  }
  const { initOAPIMcpServer } = await import('@larksuiteoapi/lark-mcp/dist/mcp-server/shared/init.js');
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js');
  const { mcpServer, larkClient } = initOAPIMcpServer({
    appId: config.appId,
    appSecret: config.appSecret,
    domain,
    tokenMode: 'tenant_access_token',
    tools: [...allowedTools],
    toolNameCase: 'dot',
    language: 'zh',
    oauth: false,
  });
  const actual = larkClient.getTools().map(tool => tool.name).sort();
  if (JSON.stringify(actual) !== JSON.stringify([...allowedTools].sort())) {
    throw new SafeError('官方工具目录与只读白名单不一致，拒绝启动。');
  }
  if (offline) {
    // Offline handshake may list tools but must never execute a Feishu API call.
    larkClient.client = null;
  }
  const transport = new StdioServerTransport();
  // Do not return an app credential even if an upstream error unexpectedly echoes it.
  const send = transport.send.bind(transport);
  transport.send = message => {
    let text = JSON.stringify(message);
    for (const secret of [config.appSecret, config.appId]) {
      const encoded = JSON.stringify(secret).slice(1, -1);
      text = text.split(encoded).join('[REDACTED]');
    }
    return send(JSON.parse(text));
  };
  await mcpServer.connect(transport);
  process.stdin.once('end', () => { void mcpServer.close().finally(() => process.exit(0)); });
} catch (error) {
  process.stderr.write(`${error instanceof SafeError ? error.message : '飞书 MCP 启动失败；请检查独立依赖及本地配置。未输出内部异常或密钥。'}\n`);
  process.exitCode = 1;
}
