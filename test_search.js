import axios from 'axios';

// Test script for SearXNG search functionality
async function testSearch(query = 'test search') {
  console.log('Testing SearXNG search functionality...\n');

  // Use only the localhost SearXNG instance
  const instanceUrl = process.env.SEARXNG_URL || 'http://localhost:10000';

  let response = null;
  let successfulInstance = null;

  try {
    console.log(`🔄 Testing SearXNG instance: ${instanceUrl}`);
    const startTime = Date.now();

    response = await axios.get(`${instanceUrl}/search`, {
      params: {
        q: query,
        format: 'json',
        pageno: 1,
        limit: 3, // Reduced for testing
        safesearch: 1,
        language: 'en'
      },
      timeout: 300000 // 5 minute timeout
    });

    const endTime = Date.now();
    console.log(`✅ Successfully connected to: ${instanceUrl} (${endTime - startTime}ms)`);
    successfulInstance = instanceUrl;
  } catch (error) {
    console.error(`❌ Failed to connect to ${instanceUrl}: ${error.message}`);
    console.error('\n❌ Localhost SearXNG instance failed!');
    throw error;
  }

  // Process and display results
  const data = response.data;
  console.log(`\n📊 Search results from ${successfulInstance}:`);
  console.log(`Query: "${query}"\n`);

  if (!data.results || data.results.length === 0) {
    console.log('❌ No search results found.');
    return;
  }

  // Format results
  data.results.slice(0, 3).forEach((result, index) => {
    const title = result.title || 'No title';
    const url = result.url || '';
    const snippet = result.content ? result.content.substring(0, 100) + '...' : 'No description';

    console.log(`${index + 1}. ${title}`);
    console.log(`   URL: ${url}`);
    console.log(`   ${snippet}\n`);
  });

  console.log('✅ Test completed successfully!');
}

// Run the test
testSearch('JavaScript programming').catch(error => {
  console.error('Test failed:', error.message);
  process.exit(1);
});