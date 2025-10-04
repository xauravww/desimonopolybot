import { webSearchTool } from './tools/agent-tools.js';

// Test the web search tool
async function testWebSearch() {
  console.log('Testing web search tool...');
  try {
    const result = await webSearchTool({ query: 'new roles software' });
    console.log('Web search result:', result);
    if (result.success) {
      console.log('✅ Web search tool works correctly');
      console.log('Summary:', result.result.summary);
    } else {
      console.log('❌ Web search tool failed:', result.result);
    }
  } catch (error) {
    console.log('❌ Web search tool error:', error.message);
  }
}

testWebSearch();