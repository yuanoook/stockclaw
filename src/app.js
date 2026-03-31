const express = require('express');
const cors = require('cors');
const path = require('path');
const config = require('./utils/config');
const apiRoutes = require('./routes/api');

const app = express();

// 中间件
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// 静态文件
app.use(express.static(path.join(__dirname, '../public')));

// API路由
app.use('/api', apiRoutes);

// 首页
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/index.html'));
});

// 历史页面
app.get('/history', (req, res) => {
  res.sendFile(path.join(__dirname, '../public/history.html'));
});

// 404处理
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: '接口不存在'
  });
});

// 错误处理
app.use((err, req, res, next) => {
  console.error('服务器错误:', err);
  res.status(500).json({
    success: false,
    error: '服务器内部错误'
  });
});

// 启动服务器
app.listen(config.port, () => {
  console.log(`服务器启动成功: http://localhost:${config.port}`);
  console.log(`AI服务: ${config.ark.baseURL}/responses`);
  console.log(`模型: ${config.ark.model}`);
  console.log(`数据存储: ${path.join(__dirname, '../data')}`);
});

module.exports = app;
