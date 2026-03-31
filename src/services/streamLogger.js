const fs = require('fs');
const path = require('path');

class StreamLogger {
  constructor(companyName) {
    this.timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safeName = companyName.replace(/[\\/:*?"<>|]/g, '_');
    this.logDir = path.join(__dirname, '../../logs');
    this.logPath = path.join(this.logDir, `${this.timestamp}_${safeName}.log`);
    this.logBuffer = '';
    
    this.ensureLogDir();
    console.log(`[stream] 开始分析 ${companyName}，日志保存到: ${this.logPath}`);
  }

  ensureLogDir() {
    if (!fs.existsSync(this.logDir)) {
      fs.mkdirSync(this.logDir, { recursive: true });
    }
  }

  init(companyName, prompt) {
    this.logBuffer += `[REQUEST] company=${companyName}, prompt:\n${prompt}\n\n[RESPONSE STREAM]:\n`;
    this.writeInitial();
  }

  writeInitial() {
    fs.writeFileSync(this.logPath, this.logBuffer, 'utf8');
  }

  append(chunk) {
    this.logBuffer += chunk;
    fs.appendFileSync(this.logPath, chunk, 'utf8');
  }

  appendError(type, message) {
    const errorLine = `\n[${type.toUpperCase()}] ${message}\n`;
    this.append(errorLine);
    console.error(`[stream] ${type}:`, message);
  }

  done(fullContent, parsedData) {
    this.append(`\n[FINAL RESULT] fullContent:\n${fullContent}\n\n[PARSED JSON]:\n${JSON.stringify(parsedData, null, 2)}\n`);
    this.append('\n[DONE]\n');
    console.log(`[stream] 分析完成，日志: ${this.logPath}`);
  }

  getLogPath() {
    return this.logPath;
  }
}

module.exports = StreamLogger;
