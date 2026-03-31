const express = require('express');
const router = express.Router();
const config = require('../utils/config');
const aiService = require('../services/aiService');
const dbService = require('../services/dbService');
const StreamHandler = require('../services/streamHandler');

router.get('/company/:name', async (req, res) => {
  try {
    const pkg = require('../../package.json');
    res.setHeader('X-App-Version', pkg.version);
    res.setHeader('X-Data-Schema-Version', pkg.data_schema_version);
    
    const companyName = decodeURIComponent(req.params.name);

    const cachedData = dbService.getCompany(companyName);
    if (cachedData && cachedData.data) {
      if (dbService.isCacheValid(companyName)) {
        return res.json({
          success: true,
          data: cachedData.data,
          cached: true
        });
      }
    }

    const companyData = await aiService.getCompanyData(companyName);
    dbService.saveCompany(companyName, companyData);

    res.json({
      success: true,
      data: companyData,
      cached: false
    });
  } catch (error) {
    console.error('获取公司数据失败:', error);
    res.status(500).json({
      success: false,
      error: error.message || '获取公司数据失败'
    });
  }
});

router.get('/company-stream/:name', async (req, res) => {
  try {
    const companyName = decodeURIComponent(req.params.name);
    
    const cachedData = dbService.getCompany(companyName);
    if (cachedData && cachedData.data) {
      const now = new Date();
      const updatedTime = new Date(cachedData.updated_at);
      const expiryHours = config.cache.expiryHours;
      const isExpired = (now - updatedTime) > (expiryHours * 60 * 60 * 1000);
      
      if (!isExpired) {
        const handler = new StreamHandler(res, companyName, aiService, dbService);
        handler.sendCachedResult(cachedData);
        return;
      }
      
      if (isExpired) {
        const handler = new StreamHandler(res, companyName, aiService, dbService);
        handler.sendCachedResultAndRefresh(cachedData);
        return;
      }
    }

    const handler = new StreamHandler(res, companyName, aiService, dbService);
    await handler.handleStream();
  } catch (error) {
    console.error('流式分析失败:', error);
    if (!res.headersSent) {
      res.status(500).json({
        success: false,
        error: error.message || '流式分析失败'
      });
    }
  }
});

router.get('/search', async (req, res) => {
  try {
    const query = req.query.q || '';

    if (!query || query.length < 1) {
      return res.json({
        success: true,
        data: []
      });
    }

    const companies = dbService.getAllCompanies();
    const filtered = companies.filter(name =>
      name.toLowerCase().includes(query.toLowerCase())
    );

    res.json({
      success: true,
      data: filtered.slice(0, 10)
    });
  } catch (error) {
    console.error('搜索公司失败:', error);
    res.status(500).json({
      success: false,
      error: error.message || '搜索失败'
    });
  }
});

router.get('/history', async (req, res) => {
  try {
    const history = dbService.getHistory();
    res.json({
      success: true,
      data: history
    });
  } catch (error) {
    console.error('获取历史记录失败:', error);
    res.status(500).json({
      success: false,
      error: error.message || '获取历史记录失败'
    });
  }
});

router.delete('/history/:companyName', async (req, res) => {
  try {
    const companyName = decodeURIComponent(req.params.companyName);
    const result = dbService.deleteCompany(companyName);

    res.json({
      success: result,
      message: result ? '删除成功' : '删除失败'
    });
  } catch (error) {
    console.error('删除历史记录失败:', error);
    res.status(500).json({
      success: false,
      error: error.message || '删除失败'
    });
  }
});

router.delete('/history', async (req, res) => {
  try {
    dbService.clearHistory();
    res.json({
      success: true,
      message: '历史记录已清空'
    });
  } catch (error) {
    console.error('清空历史记录失败:', error);
    res.status(500).json({
      success: false,
      error: error.message || '清空失败'
    });
  }
});

module.exports = router;
