const fs = require('fs');
const path = require('path');
const config = require('../utils/config');
const pkg = require('../../package.json');

// 确保data目录存在
const dataDir = path.join(__dirname, '../../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

// 确保companies目录存在
const companiesDir = path.join(dataDir, 'companies');
if (!fs.existsSync(companiesDir)) {
  fs.mkdirSync(companiesDir, { recursive: true });
}

// 读取JSON文件
function readJsonFile(filePath) {
  try {
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(data);
    }
  } catch (error) {
    console.error(`读取文件失败: ${filePath}`, error);
  }
  return null;
}

// 写入JSON文件
function writeJsonFile(filePath, data) {
  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error(`写入文件失败: ${filePath}`, error);
    return false;
  }
}

// 公司数据存储（每家公司一个JSON文件）
class CompanyStorage {
  constructor() {
    this.companiesDir = companiesDir;
    this.historyFile = path.join(dataDir, 'history.json');
    this.initHistory();
  }

  initHistory() {
    if (!fs.existsSync(this.historyFile)) {
      writeJsonFile(this.historyFile, { records: [] });
    }
  }

  // 获取公司文件路径
  getCompanyFilePath(companyName) {
    // 清理公司名称，用作文件名
    const safeName = companyName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '_');
    return path.join(this.companiesDir, `${safeName}.json`);
  }

  // 获取公司数据
  getCompany(companyName) {
    const filePath = this.getCompanyFilePath(companyName);
    const data = readJsonFile(filePath);
    if (!data) return null;
    
    const currentVersion = pkg.version;
    
    if (data.data_schema_version !== currentVersion) {
      console.log(`[db] 数据格式版本不匹配 ${companyName}: 预期 v${currentVersion}, 实际 v${data.data_schema_version}，将重新分析`);
      return null;
    }
    
    return data;
  }

  // 保存公司数据
  saveCompany(companyName, companyData) {
    const filePath = this.getCompanyFilePath(companyName);
    const dataWithMeta = {
      company_name: companyName,
      data: companyData,
      data_schema_version: pkg.version,
      updated_at: new Date().toISOString()
    };
    
    if (writeJsonFile(filePath, dataWithMeta)) {
      // 更新历史记录
      this.updateHistory(companyName);
      return true;
    }
    return false;
  }

  // 删除公司数据
  deleteCompany(companyName) {
    const filePath = this.getCompanyFilePath(companyName);
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        this.removeFromHistory(companyName);
        return true;
      }
    } catch (error) {
      console.error(`删除公司文件失败: ${filePath}`, error);
    }
    return false;
  }

  // 检查缓存是否有效
  isCacheValid(companyName) {
    const data = this.getCompany(companyName);
    if (!data || !data.updated_at) return false;
    
    const now = new Date();
    const updatedTime = new Date(data.updated_at);
    const expiryTime = config.cache.expiryHours * 60 * 60 * 1000;
    
    return (now - updatedTime) < expiryTime;
  }

  // 获取所有公司列表
  getAllCompanies() {
    try {
      const files = fs.readdirSync(this.companiesDir);
      return files
        .filter(file => file.endsWith('.json'))
        .map(file => {
          const companyName = file.replace('.json', '').replace(/_/g, ' ');
          return companyName;
        });
    } catch (error) {
      console.error('读取公司目录失败:', error);
      return [];
    }
  }

  // 更新历史记录
  updateHistory(companyName) {
    const history = readJsonFile(this.historyFile) || { records: [] };
    
    // 移除已存在的记录
    history.records = history.records.filter(r => r.company_name !== companyName);
    
    // 添加新记录到开头
    history.records.unshift({
      company_name: companyName,
      data_schema_version: pkg.data_schema_version,
      last_accessed: new Date().toISOString(),
      app_version: pkg.version
    });
    
    // 保留最近50条记录
    if (history.records.length > 50) {
      history.records = history.records.slice(0, 50);
    }
    
    writeJsonFile(this.historyFile, history);
  }

  // 从历史记录中移除
  removeFromHistory(companyName) {
    const history = readJsonFile(this.historyFile);
    if (history && history.records) {
      history.records = history.records.filter(r => r.company_name !== companyName);
      writeJsonFile(this.historyFile, history);
    }
  }

  // 获取历史记录
  getHistory() {
    const history = readJsonFile(this.historyFile);
    return history ? history.records : [];
  }

  // 清空历史记录
  clearHistory() {
    writeJsonFile(this.historyFile, { records: [] });
    return true;
  }
}

module.exports = new CompanyStorage();
