const axios = require('axios');
const StreamLogger = require('./streamLogger');

class StreamHandler {
  constructor(res, companyName, aiService, dbService) {
    this.res = res;
    this.companyName = companyName;
    this.aiService = aiService;
    this.dbService = dbService;
    this.logger = new StreamLogger(companyName);
    this.closed = false;
    
    this.initSSE();
  }

  initSSE() {
    this.res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
  }

  isWritable() {
    return !this.closed && this.res.writable;
  }

  sendEvent(event, data) {
    if (!this.isWritable()) {
      return false;
    }
    try {
      this.res.write(`event: ${event}\n`);
      this.res.write(`data: ${JSON.stringify(data)}\n\n`);
      return true;
    } catch (error) {
      console.error('[stream] sendEvent 失败:', error);
      this.logger.appendError('send_event_error', error.message);
      this.close();
      return false;
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.res.writable) {
      this.res.end();
    }
  }

  async handleStream() {
    try {
      const cachedData = this.checkCache();
      if (cachedData) {
        return;
      }

      const originalCreateCompletion = this.patchCreateCompletion();
      const originalStdoutWrite = this.patchStdout();

      try {
        const prompt = this.aiService.buildPrompt(this.companyName);
        this.logger.init(this.companyName, prompt);
        
        const responseText = await this.aiService.analyzeCompanyWithSearch(prompt);
        const companyData = this.aiService.parseResponse(responseText);
        
        this.dbService.saveCompany(this.companyName, companyData);
        this.logger.done(responseText, companyData);
        
        const savedData = this.dbService.getCompany(this.companyName);
        this.sendEvent('result', {
          success: true,
          data: savedData.data,
          cached: false,
          updated_at: savedData.updated_at
        });
      } finally {
        process.stdout.write = originalStdoutWrite;
        this.aiService.createCompletion = originalCreateCompletion;
      }

      this.close();
      console.log(`[stream] 分析完成 ${this.companyName}, 日志: ${this.logger.getLogPath()}`);
    } catch (error) {
      console.error('[stream] 流式处理失败:', error);
      this.logger.appendError('fatal', error.message);
      if (this.isWritable()) {
        this.sendEvent('error', { message: error.message });
        this.close();
      }
    }
  }

  sendCachedResult(data) {
    this.logger.append('[CACHED] 使用有效缓存数据\n');
    this.sendEvent('result', {
      success: true,
      data: data.data,
      cached: true,
      expired: false,
      updated_at: data.updated_at
    });
    this.close();
  }

  sendCachedResultAndRefresh(oldData) {
    this.logger.append('[CACHED] 缓存已过期，先返回旧数据，后台刷新\n');
    this.logger.append(`[CACHED] 旧数据更新时间: ${oldData.updated_at}\n`);
    
    this.sendEvent('result', {
      success: true,
      data: oldData.data,
      cached: true,
      expired: true,
      updated_at: oldData.updated_at
    });
    
    this.close();
    
    this.refreshInBackground(oldData);
  }

  async refreshInBackground(oldData) {
    try {
      const originalCreateCompletion = this.patchCreateCompletion();
      const originalStdoutWrite = this.patchStdout();

      const prompt = this.aiService.buildPrompt(this.companyName);
      this.logger.init(this.companyName, prompt);

      const responseText = await this.aiService.analyzeCompanyWithSearch(prompt);
      const companyData = this.aiService.parseResponse(responseText);

      this.dbService.saveCompany(this.companyName, companyData);
      this.logger.done(responseText, companyData);

      console.log(`[stream] 后台刷新完成: ${this.companyName}`);
    } catch (error) {
      console.error(`[stream] 后台刷新失败: ${this.companyName}`, error);
      this.logger.appendError('background_refresh', error.message);
    } finally {
      process.stdout.write = originalStdoutWrite;
      this.aiService.createCompletion = originalCreateCompletion;
    }
  }

  checkCache() {
    if (this.dbService.isCacheValid(this.companyName)) {
      const cachedData = this.dbService.getCompany(this.companyName);
      if (cachedData && cachedData.data) {
        this.sendCachedResult(cachedData.data);
        return cachedData.data;
      }
    }
    return null;
  }

  patchStdout() {
    const originalStdoutWrite = process.stdout.write;
    let buffer = '';

    process.stdout.write = (chunk) => {
      if (typeof chunk === 'string') {
        if (chunk.includes('🤔 AI思考中')) {
          this.sendEvent('thinking_start', {});
        } else if (chunk.includes('🔍 开始搜索')) {
          this.sendEvent('search_start', {});
        } else if (chunk.includes('✅ 搜索完成')) {
          this.sendEvent('search_complete', {});
        } else if (chunk.includes('📝 本次搜索关键词：')) {
          const keyword = chunk.replace('📝 本次搜索关键词：', '').trim();
          this.sendEvent('search_keyword', { keyword });
        } else if (chunk.includes('💬 AI回答')) {
          this.sendEvent('answer_start', {});
        }
      }
      return originalStdoutWrite.call(process.stdout, chunk);
    };

    return originalStdoutWrite;
  }

  patchCreateCompletion() {
    const aiService = this.aiService;
    const originalCreateCompletion = aiService.createCompletion.bind(aiService);
    const logger = this.logger;
    const sendEvent = this.sendEvent.bind(this);
    const isWritable = this.isWritable.bind(this);

    aiService.createCompletion = async (messages) => {
      return new Promise((resolve, reject) => {
        const requestBody = {
          model: aiService.config.model,
          stream: true,
          tools: [
            {
              type: 'web_search',
              max_keyword: 50
            }
          ],
          input: messages.map(msg => ({
            role: msg.role,
            content: [
              {
                type: 'input_text',
                text: msg.content
              }
            ]
          }))
        };

        axios.post(
          `${aiService.config.baseURL}/responses`,
          requestBody,
          {
            headers: {
              'Authorization': `Bearer ${aiService.config.apiKey}`,
              'Content-Type': 'application/json'
            },
            timeout: 300000,
            responseType: 'stream'
          }
        ).then(response => {
          let fullContent = '';
          let buffer = '';

          response.data.on('data', (chunk) => {
            if (!isWritable()) return;

            const chunkStr = chunk.toString();
            logger.append(chunkStr);

            buffer += chunkStr;
            const lines = buffer.split('\n');
            buffer = lines.pop();

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed) continue;

              if (trimmed.startsWith('event: ')) {
                continue;
              } else if (trimmed.startsWith('data: ')) {
                const jsonStr = trimmed.slice('data: '.length).trim();
                if (!jsonStr || jsonStr === '[DONE]') {
                  continue;
                }

                try {
                  const data = JSON.parse(jsonStr);

                  if (data.type === 'response.reasoning_summary_text.delta' && data.delta) {
                    sendEvent('thinking_delta', {
                      delta: data.delta,
                      output_index: data.output_index || 0,
                      sequence_number: data.sequence_number
                    });
                  }

                  if (data.type && data.type.includes('web_search_call')) {
                    if (data.type.includes('in_progress')) {
                      sendEvent('search_start', {});
                    } else if (data.type.includes('completed')) {
                      sendEvent('search_complete', {});
                    }
                  }

                  if (data.type === 'response.output_item.done' && data.item
                      && data.item.id && data.item.id.startsWith('ws_')) {
                    if (data.item.action && data.item.action.query) {
                      sendEvent('search_keyword', { keyword: data.item.action.query });
                    }
                  }

                  if (data.type === 'response.output_text.delta' && data.delta) {
                    sendEvent('answer_delta', {
                      delta: data.delta,
                      output_index: data.output_index || 0,
                      sequence_number: data.sequence_number
                    });
                    fullContent += data.delta;
                  }
                } catch (e) {
                  logger.appendError('json_parse', e.message);
                }
              }
            }
          });

          response.data.on('end', () => {
            if (buffer.trim()) {
              logger.append(buffer);
            }
            resolve(fullContent);
          });

          response.data.on('error', (error) => {
            logger.appendError('stream_error', error.message);
            reject(error);
          });
        }).catch(error => {
          logger.appendError('request_error', error.message);
          reject(error);
        });
      });
    };

    return originalCreateCompletion;
  }
}

module.exports = StreamHandler;
