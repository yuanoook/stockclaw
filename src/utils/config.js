require('dotenv').config();

module.exports = {
  port: process.env.PORT || 3000,
  ark: {
    apiKey: process.env.ARK_API_KEY || '',
    model: process.env.ARK_MODEL || 'doubao-seed-1-6-250615',
    baseURL: 'https://ark.cn-beijing.volces.com/api/v3'
  },
  cache: {
    expiryHours: parseInt(process.env.CACHE_EXPIRY_HOURS) || 24
  },
  dataPath: {
    history: './data/history.json',
    cache: './data/cache.json'
  }
};
