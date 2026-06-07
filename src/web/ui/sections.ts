function topbar(): string {
  return String.raw`
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="#home"><span class="brand-mark">R</span><span>relay-check<small>中转 API 体检</small></span></a>
        <nav class="tabs" aria-label="主导航">
          <button class="tab is-active" data-route-link="home">首页</button>
          <button class="tab" data-route-link="leaderboard">天梯排行</button>
          <button class="tab" data-route-link="official">官方 API 状态</button>
        </nav>
        <div class="theme" role="radiogroup" aria-label="主题">
          <button data-theme-choice="light">浅色</button>
          <button data-theme-choice="black">黑色</button>
          <button class="is-active" data-theme-choice="system">系统</button>
        </div>
      </div>
    </header>`;
}

function homeSection(): string {
  return String.raw`
      <section data-route="home" class="is-active">
        <div class="hero">
          <span class="eyebrow"><span class="dot"></span>RELAY DETECT · v4.1</span>
          <h1>中转站检测 · <em>识别风险</em> · 建立证据。</h1>
          <p>输入 Base URL 和 API Key，探测协议和模型目录后运行 6 维测试；结果自动进入天梯。Key 只用于本次请求，不保存、不进入报告、不写入公开榜单。</p>
        </div>
        <div class="stagebar" aria-label="检测驾驶舱">
          <div class="stage is-active" data-stage-step="detect"><b>端点探测</b><span>确认协议与模型目录</span></div>
          <div class="stage" data-stage-step="models"><b>模型列表</b><span>从探测目录选择样本</span></div>
          <div class="stage" data-stage-step="config"><b>测试配置</b><span>选择套件并验证</span></div>
          <div class="stage" data-stage-step="running"><b>运行中</b><span>实时记录维度进度</span></div>
          <div class="stage" data-stage-step="report"><b>报告生成</b><span>汇总并发布天梯</span></div>
        </div>
        <div class="grid home-grid">
          <div class="grid">
            <article class="card">
              <div class="card-head"><div><h2>1. 连接中转站</h2><div class="sub">先探测协议和模型列表。模型不允许手动输入，必须来自中转站 /models。</div></div><span id="detectChip" class="chip">待探测</span></div>
              <div class="card-body">
                <div class="fields">
                  <label class="field">Base URL<div class="input mono"><span>URL</span><input id="baseUrl" spellcheck="false" placeholder="https://relay.example.com/v1" /></div></label>
                  <label class="field">API Key<div class="input mono"><span>KEY</span><input id="apiKey" type="password" autocomplete="off" placeholder="sk-..." /></div></label>
                </div>
                <div class="summary-grid" style="margin-top:14px">
                  <div class="mini"><span>协议</span><b id="protocolText">--</b></div>
                  <div class="mini"><span>Resolved URL</span><b id="resolvedText">--</b></div>
                  <div class="mini"><span>模型数</span><b id="modelCount">--</b></div>
                  <div class="mini"><span>Responses</span><b id="responsesText">--</b></div>
                </div>
                <div class="actions"><span class="sub" style="margin-right:auto">测试完成后请及时从中转站删除临时 Key。</span></div>
              </div>
            </article>

            <article class="card">
              <div class="card-head model-card-head">
                <div><h2>2. 选择模型</h2><div class="sub">探测后展示中转站 /models 返回的模型，默认全不选。</div></div>
                <div class="model-head-actions"><span id="modelChip" class="chip">等待探测</span><button id="detectBtn" class="btn secondary">探测模型</button></div>
              </div>
              <div class="card-body">
                <div id="modelList" class="model-list"><div class="mini"><span>尚未探测</span><b>点击上方“探测模型”</b></div></div>
              </div>
            </article>

            <article class="card">
              <div class="card-head"><div><h2>4. 检测报告</h2><div class="sub">先给结论，再给多模型矩阵，最后展开关键 evidence。</div></div><span id="resultChip" class="chip">未运行</span></div>
              <div class="card-body"><div id="results" class="results"><div class="empty-report"><span class="chip">等待运行</span><b>完成检测后生成专业评估报告</b><p>报告会自动生成公开详情页并进入天梯；API Key 不会保存或展示。</p></div></div></div>
            </article>
          </div>

          <aside class="grid">
            <article class="card">
              <div class="card-head"><div><h2>3. 测试配置</h2><div class="sub">测试结果自动进入天梯；需要人机验证，Key 不会被收集。</div></div><span class="chip ok">自动上榜</span></div>
              <div class="card-body grid">
                <div class="suite-row">
                  <div class="seg">
                    <button class="is-active" data-suite="quick"><b>Quick</b><div class="sub">22 请求 / 模型</div></button>
                    <button data-suite="standard"><b>Standard</b><div class="sub">35 请求 / 模型</div></button>
                    <button data-suite="deep"><b>Deep</b><div class="sub">62 请求 / 模型</div></button>
                    <button data-suite="agent"><b>Agent</b><div class="sub">28 请求 / 模型</div></button>
                  </div>
                </div>
                <div class="rank-policy">
                  <div class="rank-policy-head">
                    <div><b>天梯数据将自动提交</b><div class="sub">收集中转站公开摘要和分数，不收集 API Key。</div></div>
                    <span class="chip ok">Key excluded</span>
                  </div>
                  <div class="rank-scope">
                    <span><b>收集</b> relay 标识、host/rootPath、协议、模型摘要、六维分数、时间戳</span>
                    <span><b>不收集</b> API Key、Authorization、请求正文原文、敏感 header</span>
                  </div>
                </div>
                <div class="captcha" id="captchaPanel">
                  <div><b>人机验证</b><div id="captchaModeText" class="sub">正在读取验证配置</div></div>
                  <label id="localCaptchaControl" class="local-captcha"><span>本地验证</span><input id="captcha" type="checkbox" /></label>
                  <div id="turnstileMount" class="turnstile-box hidden"></div>
                </div>
                <div class="summary-grid">
                  <div class="mini"><span>已选模型</span><b id="selectedCount">0</b></div>
                  <div class="mini"><span>预计请求</span><b id="requestEstimate">0</b></div>
                  <div class="mini"><span>Token 量级</span><b id="tokenEstimate">--</b></div>
                  <div class="mini"><span>耗时</span><b id="durationEstimate">--</b></div>
                </div>
                <button id="runBtn" class="btn primary" disabled>开始测试并进入天梯</button>
              </div>
            </article>
            <article class="card">
              <div class="card-head"><div><h2>六维检测</h2><div class="sub">总分不是唯一结论，重点看弱项和证据。</div></div></div>
              <div class="card-body"><div id="dimensionHelp" class="dimension-list"></div></div>
            </article>
          </aside>
        </div>
      </section>`;
}

function leaderboardSection(): string {
  return String.raw`
      <section data-route="leaderboard">
        <div class="hero">
          <span class="eyebrow"><span class="dot"></span>LEADERBOARD</span>
          <h1>中转站 <em>天梯排行</em>。</h1>
          <p>综合榜看整体质量；OpenAI / GPT 系和 Claude 系独立排名，避免一个模型族表现掩盖另一个模型族风险。</p>
        </div>
        <div class="leader-tabs" role="tablist" aria-label="榜单类型">
          <button class="is-active" data-family="all">
            <span class="tab-kicker">BALANCED</span>
            <b>综合榜</b>
            <span>按 GPT / Claude 族榜均衡合成，看整体质量和短板。</span>
            <small class="mono" data-family-meta="all">family=all</small>
          </button>
          <button data-family="openai">
            <span class="tab-kicker">OPENAI-LIKE</span>
            <b>OpenAI / GPT 系</b>
            <span>只看 GPT 模型族，重点判断 SDK、stream、tool、JSON。</span>
            <small class="mono" data-family-meta="openai">family=openai</small>
          </button>
          <button data-family="claude">
            <span class="tab-kicker">CLAUDE-LIKE</span>
            <b>Claude 系</b>
            <span>只看 Claude 模型族，重点判断多轮、长输出和 agent 风险。</span>
            <small class="mono" data-family-meta="claude">family=claude</small>
          </button>
        </div>
        <div class="leader-note">
          <span><b id="leaderTitle">综合榜</b>：<span id="leaderSub">family=all · balanced aggregation</span></span>
          <span class="mono" id="leaderPolicy">latest×30% · median7d×40% · trust×30%</span>
        </div>
        <div class="leader-data-note" aria-label="天梯数据口径">
          <div class="note-card"><b>中转站匹配</b><span>按探测后的 canonical base URL + HMAC 聚合；不是原始输入全等，也不是只按 host 合并。</span></div>
          <div class="note-card"><b>当前榜单口径</b><span id="leaderScopeText">综合榜读取 family=all 聚合行；先分别计算 GPT / Claude 族榜，再均衡合成。</span></div>
          <div class="note-card"><b>测试次数</b><span id="leaderTestCountScopeText">表格测试数为综合榜去重 run 数，并展示 GPT / Claude 分项次数。</span></div>
        </div>
        <div class="summary-grid leader-kpis">
          <div class="mini"><span>有效中转站</span><b id="leaderRankedCount">--</b></div>
          <div class="mini"><span>样本数</span><b id="leaderSampleCount">--</b></div>
          <div class="mini"><span>平均榜单分</span><b id="leaderAverageScore">--</b></div>
          <div class="mini"><span>Trust 中位数</span><b id="leaderMedianTrust">--</b></div>
        </div>
        <div class="toolbar">
          <div class="toolbar-left">
            <select id="leaderModelFilter"><option value="">全部模型</option></select>
            <select id="leaderSort">
              <option value="leaderboard">榜单分</option>
              <option value="latest">最新分</option>
              <option value="median_7d">7d 中位数</option>
              <option value="trust">信任度</option>
              <option value="latency">连接速率</option>
            </select>
          </div>
          <input id="leaderSearch" placeholder="搜索 host / path / 模型" />
        </div>
        <article class="card">
          <div class="card-head"><div><h2>榜单数据</h2><div class="sub">切换榜单会读取对应 family 聚合行，不是前端过滤综合榜。</div></div></div>
          <div class="table-wrap"><table class="leader-table"><thead><tr><th>#</th><th>地址</th><th>等级 / 分数</th><th>连接速率</th><th>模型覆盖</th><th>样本</th><th>最近测试</th></tr></thead><tbody id="leaderRows"></tbody></table></div>
        </article>
      </section>`;
}

function officialSection(): string {
  return String.raw`
      <section data-route="official">
        <div class="hero">
          <span class="eyebrow"><span class="dot"></span>OFFICIAL STATUS</span>
          <h1>官方 API <em>状态</em>。</h1>
          <p>OpenAI、Claude、Gemini 三个官方状态用于解释外部上下文，不替代 relay 实测。</p>
        </div>
        <div class="grid official-grid">
          <article class="card"><div class="card-head"><div><h2>官方来源</h2><div class="sub">OpenAI / Claude / Gemini 状态页同步</div></div></div><div class="card-body"><div id="providerList" class="provider-list"></div></div></article>
          <article class="card"><div class="card-head"><div><h2 id="officialTitle">官方状态</h2><div id="officialUpdated" class="sub">--</div></div><span id="officialState" class="chip">--</span></div><div class="card-body grid"><div id="officialOverview" class="official-overview"></div><div class="summary-grid" id="officialKpis"></div><div id="officialComponents" class="dimension-list"></div><div id="officialEvents" class="dimension-list"></div></div></article>
        </div>
      </section>`;
}

function detailSection(): string {
  return String.raw`
      <section data-route="detail">
        <div class="hero">
          <span class="eyebrow"><span class="dot"></span>RELAY DETAIL</span>
          <h1 id="detailTitle">公开结果 <em>详情</em>。</h1>
          <p id="detailSubtitle">从天梯榜单进入，查看公开 run 摘要、模型分和连接测速。这里不展示 API Key 或原始请求证据。</p>
        </div>
        <div class="leader-tabs detail-family-tabs" role="tablist" aria-label="详情口径">
          <button class="is-active" data-detail-family="all">
            <span class="tab-kicker">DETAIL · BALANCED</span>
            <b>综合详情</b>
            <span>展示 GPT / Claude 双族覆盖、综合榜得分、历史和测速。</span>
            <small class="mono">family=all</small>
          </button>
          <button data-detail-family="openai">
            <span class="tab-kicker">DETAIL · GPT</span>
            <b>OpenAI / GPT</b>
            <span>聚焦 GPT 族的协议、tool calling、JSON schema 和流式兼容。</span>
            <small class="mono">family=openai</small>
          </button>
          <button data-detail-family="claude">
            <span class="tab-kicker">DETAIL · CLAUDE</span>
            <b>Claude</b>
            <span>聚焦 Claude 族的长输出、多轮、stream event 和 agent 风险。</span>
            <small class="mono">family=claude</small>
          </button>
        </div>
        <div class="grid detail-grid">
          <article class="card">
            <div class="card-head">
              <div><h2>公开运行摘要</h2><div id="detailMeta" class="sub">等待选择天梯行</div></div>
              <span id="detailStatus" class="chip">--</span>
            </div>
            <div class="card-body grid">
              <div class="summary-grid">
                <div class="mini"><span>综合分</span><b id="detailScore">--</b></div>
                <div class="mini"><span>等级</span><b id="detailGrade">--</b></div>
                <div class="mini"><span>Suite</span><b id="detailSuite">--</b></div>
                <div class="mini"><span>模型数</span><b id="detailModelCount">--</b></div>
              </div>
              <div id="detailModels" class="dimension-list"></div>
              <button id="detailBackBtn" class="btn ghost">返回天梯</button>
            </div>
          </article>
          <aside class="card probe-card">
            <div class="card-head">
              <div><h2>连接测速</h2><div id="probeMeta" class="sub">进入详情后自动测速，也可手动重新测。</div></div>
              <span id="probeStatus" class="chip">待测速</span>
            </div>
            <div class="card-body grid">
              <div class="probe-bars">
                <div class="probe-bar"><span>DNS</span><div class="bar"><i id="probeDnsBar" style="--w:0%;--c:var(--accent)"></i></div><b id="probeDns">--</b></div>
                <div class="probe-bar"><span>TCP</span><div class="bar"><i id="probeTcpBar" style="--w:0%;--c:var(--primary)"></i></div><b id="probeTcp">--</b></div>
                <div class="probe-bar"><span>TLS</span><div class="bar"><i id="probeTlsBar" style="--w:0%;--c:var(--warn)"></i></div><b id="probeTls">--</b></div>
                <div class="probe-bar"><span>TTFB</span><div class="bar"><i id="probeTtfbBar" style="--w:0%;--c:var(--info)"></i></div><b id="probeTtfb">--</b></div>
              </div>
              <div class="summary-grid">
                <div class="mini"><span>总耗时</span><b id="probeTotal">--</b></div>
                <div class="mini"><span>HTTP</span><b id="probeHttp">--</b></div>
                <div class="mini"><span>目标 IP</span><b id="probeIp">--</b></div>
                <div class="mini"><span>尝试</span><b id="probeAttempts">--</b></div>
              </div>
              <button id="probeBtn" class="btn secondary" disabled>重新测速</button>
              <div id="probeHistory" class="dimension-list"><div class="mini"><span>历史测速</span><b>暂无数据</b></div></div>
            </div>
          </aside>
        </div>
      </section>`;
}

export function appBody(): string {
  return String.raw`
    ${topbar()}
    <div id="toastHost" class="toast-host" aria-live="polite" aria-atomic="true"></div>
    <main class="shell">
      ${homeSection()}
      ${leaderboardSection()}
      ${detailSection()}
      ${officialSection()}
    </main>`;
}
