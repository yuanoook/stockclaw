const axios = require('axios');
const config = require('../utils/config');

class AIService {
  constructor() {
    this.config = config.ark;
  }

  buildPrompt(companyName) {
    const now = new Date();
    const dateStr = `${now.getFullYear()}年${String(now.getMonth() + 1).padStart(2, '0')}月${String(now.getDate()).padStart(2, '0')}日 ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    return `当前时间是 ${dateStr}，请基于这个时间点分析公司"${companyName}"，提供以下信息：

  1. 基本信息：
- 创始人及年龄
- 成立时间
- 估值/市值（上市公司写市值，未上市公司写估值）
- 动态PE / 静态PE
- 利润状况（最近几年趋势，现金流情况）
- 公司官网
- 最新财报发布日期
- 所属行业

  2. 供应链关系：
- 关键供应商（按合作重要程度从高到低排序，**每个至少列出3个，最多10个**，必须列出具体公司，一定要多搜索确认）
- 关键客户（按合作重要程度从高到低排序，**每个至少列出3个，最多10个**，必须列出具体公司，一定要多搜索确认）
- 关键竞争对手（按竞争激烈程度从高到低排序，**每个至少列出3个，最多10个**，必须列出具体公司，一定要多搜索确认）

**注意：必须使用常用简称，不用带"股份有限公司"、"集团控股"这些后缀，保持简洁。每个条目必须是一个真实可搜索的公司。必须至少列出3个，如果找不到10个，列出你能找到的所有真实公司，但最少不能少于3个。只需要列出公司名称，不需要额外描述。**

  3. 投资价值分析：
- 综合评分（1-10分，1分最低，10分最高）
- 评分理由（必须**充分搜索研究**，详细分析以下方面：
  * 公司核心优势：护城河、品牌、技术、市场份额等
  * 主要风险：竞争风险、政策风险、行业周期、财务风险等
  * 股价估值分析：PE、PB估值水平，和历史、同行对比
  * 现金流健康度：经营现金流质量，资本开支，自由现金流情况
  * 政策环境影响：行业政策是否支持
  * 总结投资逻辑

理由需要充分，不少于300字，必须基于搜索到的最新事实分析）

请以JSON格式返回，严格按照以下格式：
{
  "basic_info": {
    "founder": "创始人姓名",
    "founder_age": 年龄或"未知",
    "founded_year": "成立年份",
    "valuation": "估值/市值",
    "pe_dynamic": "动态 PE",
    "pe_static": "静态 PE",
    "profit_status": "利润状况描述，包含最近几年趋势和现金流情况",
    "cash_flow": "现金流状况描述",
    "official_website": "公司官网URL",
    "latest_report_date": "最新财报发布日期",
    "industry": "所属行业"
  },
  "relationships": {
    "suppliers": ["供应商简称", "供应商简称", ...],
    "customers": ["客户简称", "客户简称", ...],
    "competitors": ["竞争对手简称", "竞争对手简称", ...]
  },
  "investment_analysis": {
    "overall_score": "综合推荐分数 1-10，整数",
    "score_reason": "详细的评分理由，充分分析优势、风险、估值、现金流、政策等"
  }
}

注意：
1. 所有字段必须填写，如果不确定请写"未知"
2. 推荐分数必须是1-10的整数
3. 供应商/客户/竞争对手只需要列出公司名称，不需要描述
4. 案例公司名称必须是完整公司名，可以用于进一步搜索分析
5. 返回纯JSON，不要包含其他文字`;
  }

  async createCompletion(messages) {
    try {
      const requestBody = {
        model: this.config.model,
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

      const response = await axios.post(
        `${this.config.baseURL}/responses`,
        requestBody,
        {
          headers: {
            'Authorization': `Bearer ${this.config.apiKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 300000,
          responseType: 'stream'
        }
      );

      let fullContent = '';
      let thinkingStarted = false;
      let answeringStarted = false;

      return new Promise((resolve, reject) => {
        let buffer = '';
        response.data.on('data', (chunk) => {
          buffer += chunk.toString();
          const lines = buffer.split('\n');
          buffer = lines.pop();

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;

            if (trimmed.startsWith('event: ')) {
              const eventType = trimmed.slice('event: '.length);
              continue;
            } else if (trimmed.startsWith('data: ')) {
              const jsonStr = trimmed.slice('data: '.length).trim();
              if (!jsonStr || jsonStr === '[DONE]') {
                continue;
              }

              try {
                const data = JSON.parse(jsonStr);

                if (data.type === 'response.reasoning_summary_text.delta' && data.delta) {
                  if (!thinkingStarted) {
                    const now = new Date();
                    const timeStr = now.toLocaleTimeString('zh-CN');
                    console.log(`\n🤔 AI思考中 [${timeStr}]:`);
                    thinkingStarted = true;
                  }
                  process.stdout.write(data.delta);
                  continue;
                }

                if (data.type && data.type.includes('web_search_call')) {
                  if (data.type.includes('in_progress')) {
                    const now = new Date();
                    const timeStr = now.toLocaleTimeString('zh-CN');
                    console.log(`\n\n🔍 开始搜索 [${timeStr}]`);
                  } else if (data.type.includes('completed')) {
                    const now = new Date();
                    const timeStr = now.toLocaleTimeString('zh-CN');
                    console.log(`\n✅ 搜索完成 [${timeStr}]`);
                  }
                  continue;
                }

                if (data.type === 'response.output_item.done' && data.item && data.item.id && data.item.id.startsWith('ws_')) {
                  if (data.item.action && data.item.action.query) {
                    console.log(`\n📝 本次搜索关键词：${data.item.action.query}`);
                  }
                  continue;
                }

                if (data.type === 'response.output_text.delta' && data.delta) {
                  if (!answeringStarted) {
                    const now = new Date();
                    const timeStr = now.toLocaleTimeString('zh-CN');
                    console.log(`\n\n💬 AI回答 [${timeStr}]:`);
                    console.log('-'.repeat(50));
                    answeringStarted = true;
                  }
                  process.stdout.write(data.delta);
                  fullContent += data.delta;
                  continue;
                }

                if (data.output && Array.isArray(data.output)) {
                  for (const item of data.output) {
                    if (item.type === 'content' && item.content) {
                      fullContent += item.content;
                    } else if (item.type === 'message' && item.content) {
                      fullContent += item.content;
                    }
                  }
                } else if (data.response && data.response.output && Array.isArray(data.response.output)) {
                  for (const item of data.response.output) {
                    if (item.type === 'content' && item.content) {
                      fullContent += item.content;
                    } else if (item.type === 'message' && item.content) {
                      fullContent += item.content;
                    }
                  }
                }
              } catch (e) {
                console.error(`\n❌ JSON解析失败: ${e.message}, data: ${jsonStr}`);
                throw e;
              }
            }
          }
        });

        response.data.on('end', () => {
          console.log('\n');
          resolve(fullContent);
        });

        response.data.on('error', (error) => {
          console.error('\n❌ 流错误:', error);
          reject(error);
        });
      });
    } catch (error) {
      console.error('火山引擎AI接口调用失败:', error.response?.data || error.message);
      throw new Error(`火山引擎AI接口调用失败: ${error.message}`);
    }
  }

  async analyzeCompanyWithSearch(prompt) {
    const messages = [
      {
        role: 'system',
        content: '你是一个专业的公司分析师，擅长分析公司的商业模式、供应链关系和投资价值。请基于事实和逻辑提供分析。火山引擎已经内置了web_search工具，可以自动联网搜索。你会自动搜索获取最新信息，搜索完成后直接返回要求格式的JSON，不要添加其他文字说明。'
      },
      {
        role: 'user',
        content: prompt
      }
    ];

    return await this.createCompletion(messages);
  }

  parseResponse(responseText) {
    try {
      return JSON.parse(responseText);
    } catch (error) {
      try {
        const jsonMatch = responseText.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          return JSON.parse(jsonMatch[0]);
        }
      } catch (e) {
        console.error('JSON解析失败:', e);
        console.error('原始内容:', responseText);
      }

      return this.getDefaultStructure();
    }
  }

  getDefaultStructure() {
    return {
      basic_info: {
        founder: "未知",
        founder_age: "未知",
        founded_year: "未知",
        valuation: "未知",
        market_cap: "未知",
        pe_dynamic: "未知",
        pe_static: "未知",
        is_public: false,
        stock_code: null,
        profit_status: "未知",
        cash_flow: "未知",
        official_website: "未知",
        latest_report_date: "未知",
        industry: "未知"
      },
      relationships: {
        suppliers: [],
        customers: [],
        competitors: []
      },
      investment_analysis: {
        overall_score: 5,
        score_reason: "暂无分析"
      }
    };
  }

  async getCompanyData(companyName) {
    const prompt = this.buildPrompt(companyName);
    const response = await this.analyzeCompanyWithSearch(prompt);
    return this.parseResponse(response);
  }

  async testSearch(query) {
    const messages = [
      {
        role: 'system',
        content: '你是一个助手，可以使用联网搜索获取信息。'
      },
      {
        role: 'user',
        content: `请搜索：${query}`
      }
    ];
    console.log(`开始搜索测试[火山引擎]: ${query}`);
    const content = await this.createCompletion(messages);
    console.log('\n[DEBUG] 完整返回内容:');
    console.log(content);
    return content;
  }
}

module.exports = new AIService();
