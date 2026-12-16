import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createDouyinMcpServer } from './mcp/server.js';

const sessionToken = process.env.DOUYIN_SESSION_TOKEN;
const server = createDouyinMcpServer(sessionToken);
const transport = new StdioServerTransport();

await server.connect(transport);
