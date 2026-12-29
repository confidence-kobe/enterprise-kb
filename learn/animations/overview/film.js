/* 知识库拆解短片。
   整支片子是时间 t 的函数：frame(t) 画出第 t 秒的画面，所以能随意拖动，也能逐帧导出成视频。
   每一幕（SCENES 里的一项）有自己的三维场景，返回 { bg, update(秒), cam(秒) }。 */
{
const $ = id => document.getElementById(id)
const BLUE = '#2f4fd8', DEEP = '#1c2f8f', DESK = '#d9dad5', MARK = '#ffdf3d', INK = '#14161f'
const SERIF = '"Noto Serif SC","Songti SC","SimSun",serif', SANS = '"Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif'

/* ── 数学小工具 ── */
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const seg = (t, a, b) => clamp((t - a) / (b - a))
const io = x => x < .5 ? 4 * x ** 3 : 1 - ((-2 * x + 2) ** 3) / 2
const out = x => x >= 1 ? 1 : 1 - 2 ** (-10 * x)
const back = x => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2
const mix = (a, b, k) => a + (b - a) * k
const drop = x => x < .6 ? (x / .6) ** 2 : 1 - .12 * Math.sin((x - .6) / .4 * Math.PI)   // 落地后轻轻弹一下
const rnd = i => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s) }

/* ── 示例制度：和 eval/docs/出差管理.md 逐行一致 ── */
const DOC = ['# 出差管理办法', '', '## 申请与审批', '- 出差须提前 3 个工作日在系统提交申请，经部门负责人审批后方可预订行程。', '- 紧急出差可先口头报批，出差结束后 2 个工作日内补办手续。', '', '## 交通标准', '- 单程 4 小时以内的行程乘坐高铁二等座，不得乘飞机。', '- 单程 4 小时以上或距离超过 1000 公里的，可乘坐经济舱。', '- 部门负责人及以上级别，高铁可乘坐一等座。', '- 市内交通优先使用地铁和公交，打车须在报销时注明事由。', '', '## 住宿标准', '| 城市类型 | 每晚上限 |', '|---|---|', '| 一线城市（北上广深） | 600 元 |', '| 省会及计划单列市 | 450 元 |', '| 其他城市 | 350 元 |', '', '- 超出标准的部分由个人承担，经总经理事先批准的除外。', '', '## 出差补助', '- 出差补助每天 100 元，含餐饮和市内交通，不再另行报销餐费。', '- 当天往返的出差，补助减半。']

const LESSONS = [
 { at: 22, short: '把系统拆成单一职责的层', file: 'src/server.ts', title: '入口文件只负责装配', why: '这个文件原来有 2596 行，什么都管。现在它只把各层接起来，路由、权限、检索、模型各自成文件。改一处时，你知道去哪里找，也知道不会碰到别的。', run: 'npx tsc --noEmit' , say: '把 src/routes 里任意一个文件改坏，看报错能不能直接告诉你是哪一层' },
 { at: 42, short: '按标题切块，记住行号', file: 'src/documentChunker.ts', title: '切文档时，把标题和行号一起带走', why: '按固定字数切，一句话会被拦腰截断。按标题切，每一块单独拿出来也知道自己在讲什么；记住行号，回答才能指到具体某一行。', run: 'npx vitest run test/documentChunker.test.ts' },
 { at: 54, short: '先严后宽，最后打分', file: 'src/db.ts', title: '检索查三轮，从严到宽，合起来打分', why: '一轮找全部词都命中的，一轮找命中一部分的，一轮逐字查找。全文索引按三个字一组建立，查不到“住宿”这样的两字词，全靠最后一轮兜住。权重写成看得见的数字，排序不对时能一步步查出原因。', run: 'npx vitest run test/searchIndex.test.ts' },
 { at: 69, short: '智能体就是一个循环', file: 'src/executor.ts', title: '所谓智能体，核心是一个循环', why: '模型说要查资料，程序就去查，把结果放回对话再问它，直到它不再要工具，或者到达 8 轮上限。读完这 270 多行，你就能自己写一个。', run: 'npx vitest run test/executor.test.ts' },
 { at: 76, short: '权限写进代码，不靠提示词', file: 'src/toolScope.ts', title: '权限边界写在代码里，不写在提示词里', why: '提示词只能劝模型别越界，代码能让它越不了界。每次调用工具前先解析出真实路径，不在允许的目录里就报错。整个文件只有 64 行。', run: 'npx vitest run test/toolScope.test.ts' },
 { at: 84, short: '用普通代码检查模型', file: 'src/citationCheck.ts', title: '检查模型，不需要再用一个模型', why: '把回答里的数字拿去和原文逐字比对，不花钱、结果每次都一样。数字要整段匹配，找 60 不会误中 600。这个思路能搬到任何 AI 产品里。', run: 'npx vitest run test/citationCheck.test.ts' },
 { at: 101, short: '把失败变成待办', file: 'src/knowledgeGaps.ts', title: '答不上来的问题，是最好的需求清单', why: '同一个问题换了标点再问，也算同一条，按被问次数排序。补上文档后重新验证，如果又有人问到，它会自动重新打开。', run: 'npx vitest run test/knowledgeGaps.test.ts' },
]

/* ── 字幕：[开始, 结束, 标题, 正文, 学到什么, 文件] ── */
const CUES = [
 [-2, 5.2, '去上海出差，|住宿一晚|能报多少？', '答案写在公司某份文件的某一行里。'],
 [5.5, 10.7, '没人记得|是哪一份。', '这个项目把那一行找出来，再证明给你看。'],
 [11.3, 16, '普通聊天机器人|会答得很肯定。', '可是没有出处，你分不清它是查到的，还是编的。'],
 [16.3, 21.7, '这个项目要求|每个数字|都对得回原文。', '答案后面写着文件名和行号，点一下就能看到那一行。'],
 [22.3, 26, '把它拆开看。', '从你打字的页面，到存数据的硬盘，一共五层。'],
 [26.3, 35.4, '一个问题|从上往下|穿过每一层。', '每层只做一件事，坏了知道去哪里修。'],
 [35.7, 41.7, '答案再|从下往上回来。', '解析 PDF、识别扫描件这类重活放在旁边的线程，不卡住别人。', '入口文件只负责把各层接起来', 'src/server.ts'],
 [42.3, 47.4, '文件进来，|先按标题切开。', '按字数硬切会把一句话拦腰截断，按标题切不会。'],
 [47.7, 53.7, '每一块都带着|标题和行号。', '单独拿出一块，也知道它在讲什么、来自哪一行。', '切块时把上下文一起带走', 'src/documentChunker.ts'],
 [54.3, 58.6, '搜索时，先找|全部词都对上的。', '这个例子里，要找的词是“一线城市”和“住宿标准”。'],
 [58.9, 63, '同时，|再放宽查两轮。', '一轮收下只对上一部分词的，一轮逐字查找，专门兜住两个字的短词。'],
 [63.3, 68.7, '最后统一打分，|最高的胜出。', '分数是写死的数字，排错了能查出为什么。', '三轮从严到宽，合并后打分', 'src/db.ts'],
 [69.3, 75.8, '大模型不是|一口气答完的。', '它想一步，查一次资料，看完结果再想下一步，最多 8 轮。', '智能体的核心就是一个循环', 'src/executor.ts'],
 [76.1, 83.7, '它想越界，|程序直接拦下。', '每次调用工具都检查真实路径，不属于你的知识库，它读不到。', '权限写进代码，不靠提示词', 'src/toolScope.ts'],
 [84.3, 91.4, '回答写完，|再逐个数字|对一遍。', '600，在第 16 行找到了。'],
 [91.7, 96, '120，|原文里没有。', '先查引用的那几行附近，再查整份文件，都没有，就标出来提醒你。'],
 [96.3, 100.7, '检查模型，|不用再请|一个模型。', '只做文字比对，不花钱，每次结果都一样。', '找 60，不会误中 600', 'src/citationCheck.ts'],
 [101.3, 106.6, '答不上来的问题，|会留下一个缺口。', '同一个问题被问了三次，说明该补这份资料了。'],
 [106.9, 113.7, '补上文件，|再重新问一遍。', '答得上了，这个缺口才算关掉。', '把失败变成待办清单', 'src/knowledgeGaps.ts'],
 [114.4, 200, '七件能学走的|做法', '', '', '', true],
]
const CH = [[0, '问题'], [11, '价值'], [22, '拆解'], [42, '切块'], [54, '检索'], [69, '循环'], [84, '核验'], [101, '补缺口'], [114, '学什么']]
const DUR = 126

/* ── 画布贴图 ── */
let R
const textures = []
function tex(w, h, draw, s = 1.5) {
  const c = document.createElement('canvas'); c.width = w * s; c.height = h * s
  const g = c.getContext('2d'); g.scale(s, s); draw(g, w, h)
  const t = new THREE.CanvasTexture(c); t.anisotropy = R.capabilities.getMaxAnisotropy(); textures.push(t); return t
}
const write = (g, s, x, y, font, color = INK) => { g.font = font; g.fillStyle = color; g.textBaseline = 'middle'; g.fillText(s, x, y) }
/* 把制度的第 from 到 to 行画成一张带行号的纸 */
const PAD = 60, LH = 60
function docTex(from, to, size = 30) {
  const n = to - from + 1, w = 1240, h = PAD * 2 + n * LH
  return { w, h, y: line => (PAD + (line - from + .5) * LH) / h, map: tex(w, h, g => {
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)
    for (let i = from; i <= to; i++) {
      const y = PAD + (i - from + .5) * LH, s = DOC[i - 1]
      g.textAlign = 'right'; write(g, String(i), 78, y, `400 22px ${SANS}`, '#8d8f98'); g.textAlign = 'left'
      if (s.startsWith('# ')) write(g, s.slice(2), 116, y, `900 50px ${SERIF}`)
      else if (s.startsWith('## ')) write(g, s.slice(3), 116, y, `900 38px ${SERIF}`)
      else if (s.startsWith('|--')) { g.fillStyle = '#b9bbc2'; g.fillRect(116, y, 780, 2) }
      else if (s.startsWith('|')) { const [, a, b] = s.split('|'); const f = `${i === 14 ? 700 : 400} ${size}px ${SANS}`; write(g, a.trim(), 116, y, f); write(g, b.trim(), 700, y, f) }
      else if (s) write(g, s.replace('- ', '· '), 116, y, `400 ${size}px ${SANS}`)
    }
  }) }
}
const linesTex = () => tex(210, 297, g => {
  g.fillStyle = '#fff'; g.fillRect(0, 0, 210, 297); g.fillStyle = INK; g.fillRect(24, 26, 96, 13); g.fillStyle = '#a9acb6'
  for (let i = 0; i < 15; i++) g.fillRect(24, 58 + i * 14, i % 5 === 4 ? 70 : 130 + rnd(i) * 32, 5)
}, 1)

/* ── 建模小工具 ── */
const lam = (color, o) => new THREE.MeshLambertMaterial({ color, ...o })
const cast = m => { m.castShadow = m.receiveShadow = true; return m }
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = cast(new THREE.Mesh(geo, typeof mat === 'string' ? lam(mat) : mat)); m.position.set(x, y, z); return m }
const box = (w, h, d, mat, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z)
const cyl = (r, h, mat, x, y, z) => mesh(new THREE.CylinderGeometry(r, r, h, 48), mat, x, y, z)
const rot = (m, a) => { m.rotation.set(...a); return m }
/* 圆角板，平放，顶面在 y=0 */
function slab(w, d, h, color, r = .25) {
  const s = new THREE.Shape(), x = -w / 2, y = -d / 2
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + d - r); s.quadraticCurveTo(x + w, y + d, x + w - r, y + d)
  s.lineTo(x + r, y + d); s.quadraticCurveTo(x, y + d, x, y + d - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y)
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 10 }); g.rotateX(-Math.PI / 2); g.translate(0, -h, 0)
  return cast(new THREE.Mesh(g, lam(color)))
}
/* 一张纸：正面贴图，背面白；v0/v1 截取贴图的一段（从上往下 0..1） */
function sheet(w, h, map, v0 = 0, v1 = 1, thick = .03) {
  const g = new THREE.BoxGeometry(w, h, thick), uv = g.attributes.uv
  for (let i = 16; i < 20; i++) uv.setY(i, uv.getY(i) ? 1 - v0 : 1 - v1)
  const side = lam('#e9e9e6'), white = lam('#fff')
  return cast(new THREE.Mesh(g, [side, side, side, side, lam('#fff', { map }), white]))
}
/* 荧光笔：从左往右划开的一道半透明色 */
function stroke(w, h, color = MARK) {
  const g = new THREE.PlaneGeometry(w, h); g.translate(w / 2, 0, 0)
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, blending: THREE.MultiplyBlending, transparent: true, depthWrite: false }))
  m.scale.x = .0001; return m
}
function world(bg, floor, radius = 9, front = false) {
  const s = new THREE.Scene(); s.background = new THREE.Color(bg)
  s.add(new THREE.HemisphereLight('#fff', bg === BLUE ? '#8fa2ff' : '#cfcfca', front ? .68 : .72))
  const l = new THREE.DirectionalLight('#fff', front ? .5 : .42); front ? l.position.set(-5, 8, 15) : l.position.set(-6, 13, 9); l.castShadow = true
  l.shadow.mapSize.set(2048, 2048); l.shadow.radius = 5; l.shadow.bias = -.0006; l.shadow.normalBias = .02
  Object.assign(l.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: 45 }); s.add(l, l.target)
  if (floor != null) { const f = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.ShadowMaterial({ color: bg === BLUE ? '#0a1666' : '#2b2a24', opacity: .24 })); f.rotation.x = -Math.PI / 2; f.position.y = floor; f.receiveShadow = true; s.add(f) }
  return s
}
const M = new THREE.Object3D(), C = new THREE.Color(), V = new THREE.Vector3()

/* ── 贴在三维物体上的标签 ── */
let tagSlots = [], tagN = 0, tagCtx
let tag = function (obj, off, name, sub, k, cls = '', gap = 0) {
  if (k <= 0) return
  let el = tagSlots[tagN]
  if (!el) { el = document.createElement('div'); el.innerHTML = '<i></i><b></b><small></small>'; $('tags').append(el); tagSlots.push(el) }
  tagN++
  if (el.dataset.k !== name + sub + cls) { el.dataset.k = name + sub + cls; el.className = 'tag ' + cls; el.children[1].textContent = name; el.children[2].textContent = sub || ''; el.hidden = false; el.size = el.offsetWidth }
  V.set(...off); if (obj) { obj.updateWorldMatrix(true, false); obj.localToWorld(V) }; V.project(tagCtx.cam)
  const g = gap * tagCtx.w, x = clamp((V.x + 1) / 2 * tagCtx.w + g, 8, Math.max(8, tagCtx.w - el.size - 8)), y = (1 - V.y) / 2 * tagCtx.h
  el.style.setProperty('--w', g * out(k) + 'px')
  el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translateY(-1.1em)`; el.style.opacity = clamp(k * 1.6); el.hidden = false
}

/* ═══ 各幕 ═══ */
const SCENES = [
/* 1 纸张风暴落成一摞 */
[0, () => {
  const s = world(BLUE, -3), N = 360, map = linesTex()
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 2.97, .013), lam('#fff', { map }), N); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; s.add(im)
  const hit = 236
  for (let i = 0; i < N; i++) im.setColorAt(i, C.set(i === hit ? MARK : '#fff'))
  const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1)
  return { bg: BLUE, s, update(t) {
    for (let i = 0; i < N; i++) {
      const a = rnd(i) * 6.283 + t * (.16 + .16 * rnd(i + 9)), r = 2 + 6.2 * Math.sqrt(rnd(i + 50)), y = -2.6 + 9 * ((rnd(i + 99) + t * .012) % 1)
      P.set(Math.cos(a) * r, y + Math.sin(t * .8 + i) * .2, Math.sin(a) * r)
      Q1.setFromEuler(E.set(rnd(i + 1) * 6 + t * (.3 + rnd(i) * .5), rnd(i + 2) * 6 + t * .35, rnd(i + 3) * 6))
      const k = io(seg(t, 5 + i / N * 3, 6.5 + i / N * 3))
      Q2.setFromEuler(E.set(-Math.PI / 2, 0, (rnd(i + 4) - .5) * .22 + (i === hit ? .1 : 0)))
      M.quaternion.copy(Q1).slerp(Q2, k)
      M.position.set(mix(P.x, (rnd(i + 5) - .5) * .12 + (i === hit ? .5 * out(seg(t, 8.8, 9.8)) : 0), k), mix(P.y, -2.98 + i * .0148, k) + Math.sin(k * Math.PI) * 1.5, mix(P.z, (rnd(i + 6) - .5) * .12, k))
      M.scale.copy(one); M.updateMatrix(); im.setMatrixAt(i, M.matrix)
    }
    im.instanceMatrix.needsUpdate = true
    M.position.set(1.6, -2.98 + hit * .0148, 0); M.quaternion.identity(); M.updateMatrix()
    tag(null, [1.6, -2.98 + hit * .0148, .6], '出差管理.md', '第 16 行', seg(t, 9.4, 10), 'hot', .02)
  }, cam: t => ({ t: [0, mix(.6, -.2, io(seg(t, 4, 9))), 0], az: -.5 + t * .05, el: mix(.12, .34, io(seg(t, 4, 9))), w: mix(9, 5.6, io(seg(t, 4.5, 9))), h: mix(9, 7, io(seg(t, 4.5, 9))) }) }
}],
/* 2 没有出处的回答被有出处的回答撞倒 */
[11, () => {
  const s = world(DESK, 0, 7, true)
  const a = sheet(4.6, 3, tex(1150, 750, (g, w, h) => { g.fillStyle = '#4a4c55'; g.fillRect(0, 0, w, h); write(g, '住宿每晚可以报销', 90, 150, `400 54px ${SANS}`, '#fff'); write(g, '800 元', 80, 360, `900 230px ${SERIF}`, '#fff'); write(g, '没有出处', 90, 620, `400 44px ${SANS}`, '#d0d1d6') }), 0, 1, .12)
  a.geometry.translate(0, 1.5, 0); s.add(a)
  const B = new THREE.Group(), b = sheet(4.6, 3, tex(1150, 750, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); write(g, '一线城市住宿每晚上限', 90, 150, `400 54px ${SANS}`); write(g, '600 元', 80, 360, `900 230px ${SERIF}`); write(g, '出差管理.md:16', 110, 620, `700 52px ${SANS}`) }), 0, 1, .12)
  b.position.y = 1.5; const m = stroke(1.72, .34); m.position.set(-1.94, .52, .07); B.add(b, m); B.position.z = 1; s.add(B)
  return { bg: DESK, s, update(t) {
    a.position.y = 5 * (1 - out(seg(t, .2, 1.4))); a.rotation.x = -Math.PI / 2 * .97 * (seg(t, 5.05, 5.75) ** 2)
    a.rotation.y = .06 * Math.sin(t * .7); B.position.y = 7 * (1 - drop(seg(t, 4.5, 5.5))); B.visible = t > 4.4; B.rotation.y = -.05 + .04 * Math.sin(t * .6)
    m.scale.x = Math.max(.0001, io(seg(t, 6.3, 7.3)))
  }, cam: t => ({ t: [0, 1.45, .4], az: mix(-.34, .3, io(seg(t, 0, 11))), el: .13, w: 5.6, h: 4 }) }
}],
/* 3 拆解图 */
[22, () => tower(false)],
/* 4 按标题切块 */
[42, () => {
  const s = world(DESK, null, 7, true), d = docTex(1, 24), W = 5, H = W * d.h / d.w, rig = new THREE.Group(); s.add(rig)
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ color: '#2b2a24', opacity: .22 })); wall.position.z = -.6; wall.receiveShadow = true; rig.add(wall)
  const cut = [1, 3, 7, 13, 22, 25], v = l => l === 1 ? 0 : l === 25 ? 1 : d.y(l) - .5 * LH / d.h
  const parts = cut.slice(0, 5).map((l, i) => { const a = v(l), b = v(cut[i + 1]), m = sheet(W, (b - a) * H, d.map, a, b, .06), g = new THREE.Group(); m.position.y = 0; g.add(m); g.userData.y = H / 2 - (a + b) / 2 * H; g.userData.h = (b - a) * H; rig.add(g); return g })
  const blade = box(W + 1.2, .035, .35, BLUE); rig.add(blade)
  const mk = stroke(3.6, .2); mk.position.set(-W / 2 + .43, parts[3].userData.h / 2 - (d.y(16) - v(13)) * H, .05); parts[3].add(mk)
  const names = [, '申请与审批', '交通标准', '住宿标准', '出差补助'], from = [, 3, 7, 13, 22]
  return { bg: DESK, s, update(t, P) {
    const y = mix(H / 2 + .5, -H / 2 - .5, seg(t, 1.6, 4.6)); blade.position.set(0, y, .12); blade.scale.x = out(seg(t, 1, 1.6)) * (1 - seg(t, 4.6, 5)) + .0001; blade.visible = blade.scale.x > .01
    parts.forEach((g, i) => {
      let gap = 0; for (let j = 1; j < 5; j++) { const c = H / 2 - v(cut[j]) * H, k = back(seg(t, 1.6 + (H / 2 + .5 - c) / (H + 1) * 3, 2.3 + (H / 2 + .5 - c) / (H + 1) * 3)) * (y < c ? 1 : 0); gap += (i >= j ? -1 : 1) * .11 * k }
      const f = io(seg(t, 5.2 + i * .12, 6.6 + i * .12)), pick = io(seg(t, 8, 9))
      g.position.set(i ? (i % 2 ? -.16 : .16) * f : 0, g.userData.y + gap + (i - 2) * -.1 * f, .35 * f * i / 2 + (i === 3 ? .7 * pick : 0))
      g.rotation.y = f * .1 * (i % 2 ? 1 : -1) * (i ? 1 : 0)
      if (i) tag(g, [W / 2 - .1, g.userData.h / 2 - .2, .05], names[i], `从第 ${from[i]} 行起`, seg(t, 6.2 + i * .2, 6.8 + i * .2), i === 3 && t > 8 ? 'hot' : '', P ? -.14 : .012)
    })
    mk.scale.x = Math.max(.0001, io(seg(t, 9, 9.8)))
  }, cam: t => ({ t: [mix(0, .7, io(seg(t, 5, 7))), 0, .3], az: mix(-.42, .32, io(seg(t, .5, 11))), el: .1, w: mix(6.2, 7.8, io(seg(t, 5, 7))), h: mix(7, 8, io(seg(t, 5, 7))) }) }
}],
/* 5 检索：一片文本块里逐轮升起命中的 */
[54, () => {
  const s = world(BLUE, 0, 10), X = 20, Z = 15, N = X * Z, map = linesTex()
  const tiles = new THREE.InstancedMesh(new THREE.BoxGeometry(.46, .6, .05), lam('#fff', { map }), N), posts = new THREE.InstancedMesh(new THREE.BoxGeometry(.34, 1, .44), lam('#fff'), N)
  for (const m of [tiles, posts]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; s.add(m) }
  const WIN = 9 * X + 11, kind = new Uint8Array(N), order = [...Array(N).keys()].sort((a, b) => rnd(a + 7) - rnd(b + 7)).filter(i => i !== WIN)
  order.slice(0, 5).forEach(i => kind[i] = 1); order.slice(5, 27).forEach(i => kind[i] = 2); order.slice(27, 41).forEach(i => kind[i] = 3); kind[WIN] = 1
  const goal = i => i === WIN ? 3.1 : [0, 1.7, .8, .4][kind[i]] * (.8 + .4 * rnd(i + 3))
  const at = [0, 1.6, 5, 7.1], sweepK = (t, n) => seg(t, at[n], at[n] + 1.5)
  const scan = new THREE.Mesh(new THREE.BoxGeometry(X * .62, 2.2, .04), new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, opacity: .3, depthWrite: false })); s.add(scan)
  const d = docTex(13, 21, 34), big = sheet(5.2, 5.2 * d.h / d.w, d.map, 0, 1, .06), mk = stroke(3.2, .22); mk.position.set(-2.12, (0.5 - d.y(16)) * 5.2 * d.h / d.w, .05); big.add(mk); s.add(big)
  const demo = [WIN, order[8], order[30]]
  const pos = i => [(i % X - (X - 1) / 2) * .62, (Math.floor(i / X) - (Z - 1) / 2) * .78]
  return { bg: BLUE, s, update(t, P) {
    let on = 0; for (let n = 1; n < 4; n++) { const k = sweepK(t, n); if (k > 0 && k < 1) { on = 1; scan.position.set(0, 1.1, mix(-6.2, 6.2, k)) } } scan.visible = !!on
    const lift = io(seg(t, 11, 12.4))
    for (let i = 0; i < N; i++) {
      const [x, z] = pos(i), k = kind[i], z01 = (z + 6.2) / 12.4, pop = back(seg(t, .1 + z01 * .5 + rnd(i) * .3, .6 + z01 * .5 + rnd(i) * .3))
      const up = k ? back(seg(t, at[k] + z01 * 1.5, at[k] + z01 * 1.5 + .5)) * (t > at[k] + z01 * 1.5 ? 1 : 0) : 0
      const h = up * mix([0, 1.2, .7, .4][k], goal(i), io(seg(t, 9.2, 10.4))) + .001
      M.rotation.set(0, 0, 0); M.scale.set(1, h, 1); M.position.set(x, h / 2, z); M.updateMatrix(); posts.setMatrixAt(i, M.matrix)
      M.rotation.set(-Math.PI / 2, 0, 0); M.scale.setScalar(Math.max(.001, pop * (i === WIN ? 1 - lift : 1))); M.position.set(x, h + .03, z); M.updateMatrix(); tiles.setMatrixAt(i, M.matrix)
      tiles.setColorAt(i, C.set('#8ea2ff').lerp(new THREE.Color('#fff'), clamp(up)))
      posts.setColorAt(i, C.set(['#fff', '#fff', '#c3ceff', '#93a6f7'][k]))
    }
    for (const m of [tiles, posts]) { m.instanceMatrix.needsUpdate = true; m.instanceColor.needsUpdate = true }
    const [x, z] = pos(WIN); big.visible = lift > 0
    big.position.set(mix(x, 0, lift), mix(3.1, 4.3, lift), mix(z, 5.4, lift)); big.scale.setScalar(mix(.09, 1, lift)); big.rotation.set(mix(-Math.PI / 2, -.36, lift), 0, 0)
    mk.scale.x = Math.max(.0001, io(seg(t, 12.5, 13.2)))
    const L = [['+80 分', '全部词都命中'], ['+35 分', '命中一部分词'], ['+20 分', '逐字查找命中']]
    demo.forEach((i, n) => { const [x, z] = pos(i); tag(null, [x + .2, goal(i) * (n ? 1 : seg(t, 9.2, 10.4) * .6 + .4) + .1, z], L[n][0], L[n][1], seg(t, at[n + 1] + 1.5, at[n + 1] + 2) * (1 - seg(t, 10.8, 11.1)), n ? '' : 'hot', .012) })
  }, cam: t => ({ t: [0, mix(.4, 2.6, io(seg(t, 10.8, 12.4))), mix(0, 3, io(seg(t, 10.8, 12.4)))], az: mix(-.5, 0, io(seg(t, 0, 12.4))), el: mix(.62, .4, io(seg(t, 9, 12.4))), w: mix(13, 6.6, io(seg(t, 10.8, 12.4))), h: mix(10, 6, io(seg(t, 10.8, 12.4))) }) }
}],
/* 6 循环与围栏 */
[69, () => {
  const s = world(DESK, 0, 9), RR = 2.5, base = slab(8.4, 8.4, .3, '#fff', 4.1); base.position.y = .3; s.add(base)
  const ring = mesh(new THREE.TorusGeometry(RR, .07, 12, 90), BLUE, 0, .32, 0); ring.rotation.x = -Math.PI / 2; s.add(ring)
  const ang = [Math.PI / 2, 0, -Math.PI / 2, Math.PI], st = ang.map(a => { const g = new THREE.Group(); g.position.set(Math.cos(a) * RR, .3, Math.sin(a) * RR); g.add(cyl(.72, .22, BLUE, 0, .11, 0)); s.add(g); return g })
  // 四个站：想、选工具、读资料、放回对话
  for (let i = 0; i < 3; i++) st[0].add(mesh(new THREE.SphereGeometry(.13 + i * .09, 24, 16), '#fff', -.35 + i * .33, .4 + i * .12, 0))
  st[1].add(mesh(new THREE.TorusGeometry(.25, .07, 12, 40), '#fff', -.08, .62, 0), rot(box(.34, .1, .1, '#fff', .3, .32, 0), [0, 0, -.8]))
  const lt = linesTex(); for (let i = 0; i < 3; i++) { const p = sheet(.62, .85, lt); p.position.set(-.18 + i * .2, .65, -.15 + i * .15); st[2].add(p) }
  const pile = [...Array(4)].map((_, i) => { const p = box(.72, .1, .52, i % 2 ? '#dfe5ff' : '#fff', 0, .28 + i * .11, 0); p.rotation.y = (rnd(i) - .5) * .3; st[3].add(p); return p })
  const posts = [], FN = 44; for (let i = 0; i < FN; i++) { const a = i / FN * 6.2832, p = box(.42, .5, .07, '#fff', Math.cos(a) * 4.02, .55, Math.sin(a) * 4.02); p.rotation.y = -a + Math.PI / 2; s.add(p); posts.push(p) }
  const gate = posts[0]; gate.material = lam('#fff')
  const other = new THREE.Group(); other.position.set(6.6, 0, 0); for (let i = 0; i < 26; i++) { const p = box(1.5, .05, 2.05, '#a7a8a3', 0, .03 + i * .055, 0); p.rotation.y = (rnd(i) - .5) * .16; other.add(p) } s.add(other)
  const ball = mesh(new THREE.SphereGeometry(.27, 40, 24), MARK); s.add(ball)
  const names = [['大模型想下一步', '要不要查资料？'], ['调用工具', '检索、读文件、按名查找'], ['拿到资料', '带着文件名和行号'], ['放回对话', '再问它一次']]
  return { bg: DESK, s, update(t, P) {
    let run = t < 6.8 ? io(seg(t, .6, 6.6)) * 2.25 : 2.25   // 转两圈多，停在“调用工具”
    let a = Math.PI / 2 - run * 6.2832, r = RR, y = .62
    if (run >= 2.25) a = 0
    const go = seg(t, 7.4, 8), ret = io(seg(t, 8, 9.2)); if (t > 7.4) { r = mix(RR, 3.62, go ** 2); if (t > 8) r = mix(3.62, RR, ret); y = .62 + Math.sin(ret * Math.PI) * 1.1 }
    ball.position.set(Math.cos(a) * r, y + .35, Math.sin(a) * r)
    const hit = t > 8 ? 1 : 0; for (const i of [0, 1, 2, FN - 1, FN - 2]) { const k = out(seg(t, 7.3, 7.9)), f = i > 5 ? FN - i : i; posts[i].scale.y = 1 + k * (3.2 - f * .6); posts[i].position.y = .3 + .25 * posts[i].scale.y; posts[i].material.color.set(hit ? '#c42b2b' : '#fff'); posts[i].position.x = Math.cos(i / FN * 6.2832) * (4.02 + (hit ? .12 * Math.sin((t - 8) * 30) * Math.exp(-(t - 8) * 5) : 0)) }
    pile.forEach((p, i) => { const k = seg(t, 2.4 + i * 1.1, 2.8 + i * 1.1); p.visible = k > 0; p.position.y = .28 + i * .11 + (1 - out(k)) * 1 })
    st.forEach((g, i) => { const near = Math.exp(-(((ball.position.x - g.position.x) ** 2 + (ball.position.z - g.position.z) ** 2) * 1.2)); g.scale.setScalar(1 + near * .12)
      tag(g, [i === 3 ? -.9 : .3, i === 2 ? 1.5 : .9, i === 0 ? .9 : 0], names[i][0], P || i === 1 && t > 7.2 ? '' : names[i][1], seg(t, .8 + i * .5, 1.3 + i * .5) * (1 - seg(t, 6.9, 7.3)), near > .5 ? 'hot' : '') })
    tag(null, [3.7, 2.5, 0], '不在你的知识库里，拒绝', '', seg(t, 8, 8.3), 'bad')
    tag(null, [5.6, 1.6, 1.2], '别人的知识库', '', seg(t, 7.2, 7.6))
  }, cam: t => { const k = io(seg(t, 6.6, 8)); return { t: [mix(0, 1.9, k), .5, 0], az: mix(-.35, .32, io(seg(t, 0, 14))), el: mix(.62, .5, k), w: mix(9.4, 10.8, k), h: mix(7, 6.6, k) } } }
}],
/* 7 核验 */
[84, P0 => {
  const s = world(MARK, null, 8, true), rig = new THREE.Group(); s.add(rig)
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ color: '#6b5200', opacity: .3 })); wall.position.z = -.7; wall.receiveShadow = true; s.add(wall)
  const AW = 4.5, AH = 3.9, ans = sheet(AW, AH, tex(1000, 867, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)
    write(g, 'AI 的回答（演示）', 70, 70, `400 32px ${SANS}`, '#5f5f6b'); write(g, '一线城市住宿每晚上限', 70, 170, `400 46px ${SANS}`); write(g, '600 元', 66, 285, `900 128px ${SERIF}`); write(g, '出差管理.md:16', 590, 300, `700 38px ${SANS}`, '#2f4fd8')
    g.fillStyle = '#dcdcd8'; g.fillRect(70, 412, 860, 2)
    write(g, '出差补助每天', 70, 500, `400 46px ${SANS}`); write(g, '120 元', 66, 615, `900 128px ${SERIF}`); write(g, '出差管理.md:23', 590, 630, `700 38px ${SANS}`, '#2f4fd8') }), 0, 1, .06)
  const d = docTex(13, 24, 34), SW = 5.6, SH = SW * d.h / d.w, src = sheet(SW, SH, d.map, 0, 1, .06); rig.add(ans, src)
  const ly = l => (.5 - d.y(l)) * SH, u = SW / 1240
  const m1 = stroke(3.6, .24); m1.position.set(-SW / 2 + 100 * u, ly(16), .05); src.add(m1)
  const g1 = stroke(1.72, .09, '#15803d'); g1.position.set(-AW / 2 + .31, AH / 2 - 366 / 867 * AH, .06); ans.add(g1)
  const a2 = stroke(1.78, .62, '#ffb52e'); a2.position.set(-AW / 2 + .28, AH / 2 - 618 / 867 * AH, .045); ans.add(a2)
  const fr = new THREE.Group(), fm = lam(BLUE); fr.add(box(SW - .1, .035, .05, fm, 0, .17, .06), box(SW - .1, .035, .05, fm, 0, -.17, .06), box(.035, .375, .05, fm, -SW / 2 + .05, 0, .06), box(.035, .375, .05, fm, SW / 2 - .05, 0, .06)); src.add(fr)
  let built = null, tubes = []
  const link = (from, to) => { const mid = from.clone().lerp(to, .5); mid.z += 1.6; const g = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, to), 80, .035, 10); return cast(new THREE.Mesh(g, lam(BLUE))) }
  function lay(P) {
    if (built === P) return; built = P; tubes.forEach(x => s.remove(x))
    if (P) { ans.position.set(0, 2.6, 0); src.position.set(0, -1.5, .3); ans.rotation.y = src.rotation.y = 0 } else { ans.position.set(-2.95, .2, 0); ans.rotation.y = .16; src.position.set(2.75, 0, .2); src.rotation.y = -.12 }
    s.updateMatrixWorld(true)
    const A = y => ans.localToWorld(new THREE.Vector3(P ? 0 : -AW / 2 + 4, AH / 2 - y / 867 * AH, .05)), B = l => src.localToWorld(new THREE.Vector3(P ? .4 : -SW / 2 + .1, ly(l), .06))
    tubes = [link(A(P ? 330 : 300), B(16)), link(A(P ? 660 : 630), B(23))]; tubes.forEach(x => s.add(x))
  }
  const path = [[8.4, 23], [9, 21], [9.4, 24], [9.8, 18], [10.3, 13], [11, 24]]
  return { bg: MARK, s, update(t, P) {
    lay(P); const draw = (m, k) => { m.geometry.setDrawRange(0, Math.floor(m.geometry.index.count / 60 * clamp(k)) * 60 / 1 | 0); m.visible = k > 0 }
    draw(tubes[0], io(seg(t, 1.6, 2.8)) * (1 - seg(t, 6.8, 7.2))); draw(tubes[1], io(seg(t, 7.3, 8.3)) * (1 - io(seg(t, 11, 11.4))))
    m1.scale.x = Math.max(.0001, io(seg(t, 2.9, 3.9))); g1.scale.x = Math.max(.0001, io(seg(t, 4.1, 4.7))); a2.scale.x = Math.max(.0001, io(seg(t, 11.3, 11.9)))
    let l = 23; for (let i = 1; i < path.length; i++) l = mix(l, path[i][1], io(seg(t, path[i - 1][0], path[i][0]))); fr.position.y = ly(l); fr.visible = t > 8.3 && t < 11.3
    tag(ans, [-AW / 2 + 2.65, AH / 2 - 232 / 867 * AH, .1], '第 16 行，对上了', '', seg(t, 4.6, 4.9) * (P ? 0 : 1), 'ok')
    if (P) tag(ans, [.4, AH / 2 - 420 / 867 * AH, .1], '第 16 行，对上了', '', seg(t, 4.6, 4.9), 'ok')
    tag(ans, [P ? .4 : -AW / 2 + 2.65, AH / 2 - (P ? 745 : 562) / 867 * AH, .1], '原文里没找到', '', seg(t, 11.8, 12.1), 'bad')
    ans.position.z = .25 * Math.sin(t * .5) ** 2; 
  }, cam: (t, P) => P ? { t: [0, .55, 0], az: .1 * Math.sin(t * .2), el: .04, w: 5.9, h: 9 } : { t: [.1, 0, 0], az: mix(-.12, .1, io(seg(t, 0, 16))), el: .05, w: 11.4, h: mix(4.5, 4.15, io(seg(t, 0, 16))), box: [-.94, .94, -.74, .42] } }
}],
/* 8 缺口 */
[101, () => {
  const s = world(DESK, -3, 9, true), X = 6, Y = 4, map = linesTex(), wall = [], gx = 3, gy = 2, p = (x, y) => [(x - (X - 1) / 2) * 1.32, (y - (Y - 1) / 2) * 1.72 + .35]
  for (let y = 0; y < Y; y++) for (let x = 0; x < X; x++) { if (x === gx && y === gy) continue; const m = sheet(1.18, 1.58, map, 0, 1, .05); m.position.set(...p(x, y), 0); m.userData = { x, y }; s.add(m); wall.push(m) }
  const [hx, hy] = p(gx, gy), frame = new THREE.Group(); for (const [w, h, x, y] of [[1.28, .05, 0, .84], [1.28, .05, 0, -.84], [.05, 1.68, -.64, 0], [.05, 1.68, .64, 0]]) frame.add(box(w, h, .08, BLUE, x, y, 0)); frame.position.set(hx, hy, 0); s.add(frame)
  const qt = tex(400, 300, (g, w, h) => { g.fillStyle = BLUE; g.fillRect(0, 0, w, h); write(g, '年终奖', 40, 105, `900 84px ${SERIF}`, '#fff'); write(g, '什么时候发？', 42, 210, `700 48px ${SANS}`, '#fff') }, 1)
  const slips = [0, 1, 2, 3].map(() => { const m = sheet(1.02, .765, qt, 0, 1, .04); s.add(m); return m })
  const fill = sheet(1.18, 1.58, tex(236, 316, g => { g.fillStyle = '#fff'; g.fillRect(0, 0, 236, 316); write(g, '年终奖', 24, 44, `900 34px ${SERIF}`); g.fillStyle = '#a9acb6'; for (let i = 0; i < 12; i++) g.fillRect(24, 84 + i * 17, i % 4 === 3 ? 80 : 180, 6) }, 2), 0, 1, .05); s.add(fill)
  const mk = stroke(.94, .1); mk.position.set(-.47, .2, .03); fill.add(mk)
  return { bg: DESK, s, update(t) {
    slips.forEach((m, i) => {
      if (i < 3) { const a = .7 + i * 1.15, k = io(seg(t, a, a + 1)), f = seg(t, a + 1, a + 2); m.visible = t > a && f < 1; m.position.set(mix(-3.2 + i, hx, k), mix(-3 - i * .3, hy, k) + Math.sin(k * 3.14) * .8 - f * f * 7, mix(6, 0, k) - f * 1.6); m.rotation.set(-f * 2.4, (1 - k) * .8, (1 - k) * -.5) }
      else { const k = io(seg(t, 8, 9.1)); m.visible = t > 8; m.position.set(mix(-3, hx, k), mix(-3, hy - .28, k) + Math.sin(k * 3.14) * .9, mix(6, .08, k)); m.rotation.set(0, (1 - k) * .8, (1 - k) * -.5) }
    })
    const k = io(seg(t, 5.8, 7.2)); fill.visible = t > 5.8; fill.position.set(mix(5.5, hx, k), mix(5, hy, k), mix(5, 0, k)); fill.rotation.set(0, (1 - k) * -1.4, (1 - k) * .9)
    mk.scale.x = Math.max(.0001, io(seg(t, 9.4, 10)))
    frame.scale.setScalar(1 + .05 * Math.sin(t * 5) * (t < 7 ? 1 : 0)); frame.visible = t < 7.2
    wall.forEach(m => { const d = Math.hypot(m.userData.x - gx, m.userData.y - gy), q = t - 9.2 - d * .13; m.position.z = q > 0 ? .45 * Math.sin(Math.min(q * 5, 3.1416)) : 0; m.rotation.y = q > 0 ? .25 * Math.sin(Math.min(q * 5, 3.1416)) : 0 })
    const n = t < 1.9 ? 0 : t < 3.05 ? 1 : t < 4.2 ? 2 : 3; tag(frame, [.75, .75, .1], `没答上，被问了 ${n} 次`, '', n ? 1 - seg(t, 6.6, 7) : 0, n > 2 ? 'hot' : '')
    tag(null, [hx + .68, hy + .7, .2], '重新验证：能答上了', '', seg(t, 9.6, 9.9), 'ok')
  }, cam: t => ({ t: [.1, .2, 0], az: mix(.5, -.34, io(seg(t, 0, 12))), el: .1, w: 8.8, h: 7.9 }) }
}],
/* 9 合拢 */
[114, () => tower(true)],
]

/* 拆解图：五层加一块旁路。closing 时从展开状态合回去 */
function tower(closing) {
  const s = world(BLUE, -5.6, 10), W = 5.2, D = 3.6, L = []
  const add = (name, file, sub) => { const g = new THREE.Group(); g.add(slab(W, D, .36, '#fff')); s.add(g); L.push({ g, name, file, sub }); return g }
  const ui = add('界面', 'public/', '聊天页和管理台')
  const scr = sheet(4.5, 3, tex(1080, 720, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = '#eceef6'; g.fillRect(0, 0, 250, h); g.fillStyle = '#b9c3f2'; for (let i = 0; i < 6; i++) g.fillRect(34, 60 + i * 54, i % 2 ? 130 : 176, 16)
    g.fillStyle = BLUE; g.fillRect(560, 60, 470, 84); write(g, '住宿一晚能报多少？', 590, 102, `700 38px ${SANS}`, '#fff'); write(g, '每晚上限 600 元', 310, 236, `900 58px ${SERIF}`); g.fillStyle = MARK; g.fillRect(306, 292, 330, 54); write(g, '出差管理.md:16', 322, 320, `700 36px ${SANS}`)
    g.fillStyle = '#d3d5dc'; g.fillRect(310, 390, 640, 14); g.fillRect(310, 424, 520, 14); g.strokeStyle = '#9da3b8'; g.lineWidth = 3; g.strokeRect(310, 590, 720, 80) }), 0, 1, .1); scr.rotation.x = -Math.PI / 2; scr.position.y = .05; ui.add(scr)
  const gate = add('身份和权限', 'src/auth.ts', '每次请求都重新核对')
  for (let i = 0; i < 5; i++) { const x = -1.9 + i * .95; gate.add(box(.12, .46, 2.6, DEEP, x, .23, 0)); if (i < 4) gate.add(box(.83, .06, .3, i === 1 ? MARK : BLUE, x + .475, .2, .5)) }
  const find = add('检索', 'src/db.ts', '全文索引，加子串兜底'), dg = new THREE.BoxGeometry(.32, 1, .32), dots = new THREE.InstancedMesh(dg, lam('#fff'), 77); dots.castShadow = true
  for (let i = 0; i < 77; i++) { const h = i === 38 ? .5 : .06 + .24 * rnd(i) ** 2; M.rotation.set(0, 0, 0); M.scale.set(1, h, 1); M.position.set((i % 11 - 5) * .42, h / 2, (Math.floor(i / 11) - 3) * .44); M.updateMatrix(); dots.setMatrixAt(i, M.matrix); dots.setColorAt(i, C.set(i === 38 ? MARK : rnd(i) > .6 ? BLUE : '#a9b7f7')) } find.add(dots)
  const eng = add('大模型引擎', 'src/executor.ts', '想一步，查一步'), wheel = new THREE.Group(); wheel.add(rot(mesh(new THREE.TorusGeometry(1.05, .16, 16, 64), BLUE), [Math.PI / 2, 0, 0])); for (let i = 0; i < 3; i++) { const b = box(2, .12, .16, BLUE); b.rotation.y = i * Math.PI / 3; wheel.add(b) } wheel.add(cyl(.34, .4, DEEP)); wheel.position.y = .22; eng.add(wheel); eng.add(cyl(.42, .3, '#a9b7f7', 2, .15, .9), cyl(.42, .3, '#a9b7f7', -2, .15, -.9))
  const db = add('数据库', 'SQLite', '一个文件装下全部数据'); for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) db.add(cyl(.62, .17, j ? BLUE : DEEP, -1.6 + i * 1.6, .09 + j * .21, 0))
  const side = new THREE.Group(); side.add(slab(1.5, D * .8, .36, '#fff', .2)); const lt = linesTex(); for (let i = 0; i < 4; i++) { const p = box(.95, .05, 1.3, lam('#fff', { map: i === 3 ? lt : null }), 0, .04 + i * .09, 0); p.rotation.y = (rnd(i) - .5) * .4; side.add(p) } s.add(side)
  const ball = mesh(new THREE.SphereGeometry(.2, 32, 20), MARK); s.add(ball)
  return { bg: BLUE, s, update(t, P) {
    const open = i => closing ? 1 - io(seg(t, 1 + i * .12, 2.6 + i * .12)) : back(seg(t, 2.2 + i * .16, 3.7 + i * .16)) * (t > 2.2 ? 1 : 0)
    const fall = closing ? 0 : 9 * (1 - drop(seg(t, .1, 1.3)))
    const shake = closing && t > 3 ? .06 * Math.sin((t - 3) * 40) * Math.exp(-(t - 3) * 6) : 0
    L.forEach(({ g }, i) => { g.position.set(0, (2 - i) * mix(.85, 2.05, open(i)) + fall + shake - .2, 0) })
    wheel.rotation.y = t * 1.1; const sk = closing ? 1 - io(seg(t, .8, 2)) : io(seg(t, 13.8, 15)); side.visible = sk > 0; side.position.set(-mix(1.5, 4.1, sk), L[3].g.position.y, 0); side.scale.setScalar(Math.max(.001, sk))
    // 问题沿着前沿往下走，再带着答案回来
    const down = seg(t, 5.2, 12.8) * 4, upk = seg(t, 14, 18.6) * 4, pos = t < 13.4 ? down : 4 - upk, i0 = Math.min(3, Math.floor(pos)), f = io(clamp((pos - i0) * 1.6 - .3))
    ball.visible = !closing && t > 4.9 && t < 19.2; if (ball.visible) { const y = mix(L[i0].g.position.y, L[i0 + 1].g.position.y, f) + .22; ball.position.set(1.75, y, D / 2 + mix(-.32, .42, Math.sin(f * Math.PI))) }
    const now = Math.round(pos)
    if (!closing) L.forEach(({ g, name, file, sub }, i) => tag(g, [W / 2, -.1, D / 2 - .3], name + (P ? '' : '　' + file), sub, seg(t, 3.6 + i * .18, 4.2 + i * .18), ball.visible && now === i && t > 5 ? 'hot' : '', P ? .02 : .035))
    if (!closing) tag(side, [-.75, -.75, 1.4], '后台线程', P ? '' : '解析 PDF、识别扫描件', seg(t, 14.6, 15))
  }, cam: (t, P) => closing ? { t: [0, mix(-.4, -.3, io(seg(t, .8, 3))), 0], az: .5 + t * .07, el: .42, w: 7.4, h: mix(11.4, 7.2, io(seg(t, 1, 3.2))), box: P ? [-.9, .9, -.78, .1] : [.12, .98, -.72, .9] } : { t: [mix(0, -.3, io(seg(t, 13.6, 15))), mix(0, -.4, io(seg(t, 2, 4))), 0], az: mix(-.62, -.3, io(seg(t, 0, 5))) + .24 * Math.sin(Math.max(0, t - 5) * .14), el: mix(.5, .36, io(seg(t, 1.6, 4))), w: mix(7, mix(6.6, 8, io(seg(t, 13.6, 15))), io(seg(t, 2, 4))), h: mix(7, 10.9, io(seg(t, 2, 4))), box: P ? [-.95, .3, -.78, .4] : [-.2, .55, -.76, .92] } }
}

/* ═══ 播放器 ═══ */
const film = $('film'), cv = $('gl')
let scenes, W = 0, H = 0, T = 0, playing = false, last = 0, drag = [0, 0], cueNow = null
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches

function size() {
  const b = film.getBoundingClientRect(); if (b.width === W && b.height === H) return
  W = b.width; H = b.height; R.setPixelRatio(Math.min(devicePixelRatio, W < 700 ? 2 : 1.75)); R.setSize(W, H, false)
}
/* 让目标正好放进画面里没有文字的那一块 */
function aim(cam, c, P) {
  const [x0, x1, y0, y1] = c.box || (P ? [-.94, .94, -.76, .4] : [-.2, .96, -.74, .92]), fw = (x1 - x0) / 2, fh = (y1 - y0) / 2, tv = Math.tan(cam.fov * Math.PI / 360)
  cam.aspect = W / H; const dist = Math.max(c.h / 2 / (tv * fh), c.w / 2 / (tv * cam.aspect * fw)), az = c.az + drag[0], el = clamp(c.el + drag[1], -.1, 1.35)
  cam.position.set(c.t[0] + Math.sin(az) * Math.cos(el) * dist, c.t[1] + Math.sin(el) * dist, c.t[2] + Math.cos(az) * Math.cos(el) * dist); cam.lookAt(...c.t)
  cam.setViewOffset(W, H, -(x0 + x1) / 2 * W / 2, (y0 + y1) / 2 * H / 2, W, H); cam.updateMatrixWorld(true)
}
const idx = t => { let i = 0; while (i < SCENES.length - 1 && t >= SCENES[i + 1][0]) i++; return i }
const WIPE = .45
function draw(i, t, P, main) {
  const sc = scenes[i], lt = t - SCENES[i][0]; aim(sc.cam_, sc.cam(Math.max(0, lt), P), P); sc.s.updateMatrixWorld(true)
  tagCtx = { cam: sc.cam_, w: W, h: H }; const real = tag_; tag_ = main; sc.update(Math.max(0, lt), P); tag_ = real; R.render(sc.s, sc.cam_)
}
let tag_ = true
const tagRaw = tag; tag = function (...a) { if (tag_) tagRaw(...a) }

function frame(t) {
  size(); const P = W < H, i = idx(t); tagN = 0
  const nx = i + 1 < SCENES.length && SCENES[i + 1][0] - t < WIPE ? i + 1 : -1, pv = i && t - SCENES[i][0] < WIPE ? i - 1 : -1
  R.setScissorTest(false)
  if (nx < 0 && pv < 0) draw(i, t, P, true)
  else {
    const [a, b] = nx > 0 ? [i, nx] : [pv, i], k = io((t - SCENES[b][0] + WIPE) / (2 * WIPE)); draw(a, t, P, k < .5); R.setScissorTest(true); R.setScissor(0, 0, Math.max(1, W * k), H); draw(b, t, P, k >= .5); R.setScissorTest(false)
  }
  for (let n = tagN; n < tagSlots.length; n++) tagSlots[n].hidden = true
  const bg = scenes[i].bg; film.style.setProperty('--g', bg); film.style.setProperty('--f', bg === BLUE ? '#fff' : INK); film.classList.toggle('yellow', bg === MARK)
  // 换场时盖住文字的渐变底也跟着淡出，避免底色对不上
  $('shade').style.opacity = Math.min(1, i ? seg(t, SCENES[i][0] + WIPE * .6, SCENES[i][0] + WIPE * 1.4) : 1, i + 1 < SCENES.length ? 1 - seg(t, SCENES[i + 1][0] - WIPE * 1.4, SCENES[i + 1][0] - WIPE * .6) : 1)
  captions(t); if (scenes.ready) hud(t)
}
function captions(t) {
  const c = CUES.find(c => t >= c[0] && t < c[1] + .3)
  if (c !== cueNow) {
    cueNow = c; const [, , a = '', b = '', l = '', f = '', list] = c || []
    $('title').innerHTML = a.split('|').map(w => `<span class="w">${(w.match(/[A-Za-z0-9.:]+|\s|[^\s]/g) || []).map(x => `<span>${x}</span>`).join('')}</span>`).join('')
    $('body').textContent = b; $('body').hidden = !b; $('learn').hidden = !l; $('learn').innerHTML = l ? `能学到：${l}　<span class="src">${f}</span>` : ''; $('list').hidden = !list
  }
  if (!c) return
  const o = 1 - seg(t, c[1], c[1] + .28); $('text').style.opacity = o
  ;$('title').querySelectorAll('.w>span').forEach((e, i) => { const k = out(seg(t, c[0] + i * .028, c[0] + .55 + i * .028)); e.style.opacity = clamp(k * 1.4); e.style.transform = k < 1 ? `translateY(${((1 - k) * .6).toFixed(3)}em)` : '' })
  const n = c[2].length * .028, soft = (e, a) => { const k = out(seg(t, a, a + .7)); e.style.opacity = k; e.style.transform = k < 1 ? `translateY(${(1 - k) * 14}px)` : '' }
  soft($('body'), c[0] + .25 + n); soft($('learn'), c[0] + 1.3 + n)
  const s = $('learn').querySelector('.src'); if (s) wipe(s, io(seg(t, c[0] + 1.7 + n, c[0] + 2.4 + n)))
  if (c[6]) [...$('list').children].forEach((e, i) => { soft(e, c[0] + .9 + i * .28); wipe(e.lastChild, io(seg(t, c[0] + 1.2 + i * .28, c[0] + 1.8 + i * .28))) })
}
const wipe = (e, k) => { e.style.clipPath = k < 1 ? `inset(0 ${(1 - k) * 100}% 0 0)` : '' }
const mmss = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
function hud(t) {
  ;[...$('segs').children].forEach((e, i) => e.firstChild.style.transform = `scaleX(${seg(t, CH[i][0], CH[i + 1]?.[0] ?? DUR)})`)
  $('seek').value = t; $('seek').setAttribute('aria-valuetext', `${mmss(t)}，${CH[idx(t)][1]}`); $('time').textContent = `${mmss(t)} / ${mmss(DUR)}`
}
function setPlay(on) {
  if (on && T >= DUR - .05) T = 0
  playing = on; last = performance.now(); film.classList.toggle('paused', !on); $('play').setAttribute('aria-label', on ? '暂停' : '播放'); $('picon').setAttribute('d', on ? 'M6 4h4v16H6zM14 4h4v16h-4z' : 'M7 4l13 8-13 8z'); sync()
}
let dirty = true, seen = true
function seek(t) { T = clamp(t, 0, DUR); dirty = true; sync() }
function tick(now) {
  requestAnimationFrame(tick)
  const dt = Math.min(.1, (now - last) / 1000); last = now
  if (playing && seen) { T += dt; if (snd.node) { const at = snd.ctx.currentTime - snd.t0; if (Math.abs(at - T) > .12) T = clamp(at, 0, DUR) } if (T >= DUR) { T = DUR; setPlay(false) } drag = drag.map(v => Math.abs(v) < .001 ? 0 : v * .94); dirty = true }
  if (dirty && seen) { dirty = false; frame(T) }
}

/* ═══ 配乐：同样用代码合成 ═══ */
const snd = { on: false, ctx: null, buf: null, node: null, t0: 0 }
async function score() {
  // 切成 6 秒一段分别合成，再叠加起来：所有音符挤在一个上下文里会慢几十倍
  const sr = 44100, WIN = 6, TAIL = 6, parts = []
  const at_ = t => { const i = Math.max(0, Math.floor(t / WIN)); return parts[i] ||= { x: new OfflineAudioContext(2, (WIN + TAIL) * sr, sr), o: i * WIN } }
  const noise = new AudioBuffer({ length: sr * 2, numberOfChannels: 1, sampleRate: sr }), nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = rnd(i) * 2 - 1
  const hz = n => 440 * 2 ** ((n - 69) / 12)
  const voice = (type, f, t, len, vol, atk = .005, pan = 0, cut = 0) => { const { x, o: off } = at_(t); t -= off; const o = x.createOscillator(), g = x.createGain(), p = x.createStereoPanner(); o.type = type; o.frequency.value = f; p.pan.value = pan; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + atk); g.gain.exponentialRampToValueAtTime(.0001, t + len); let n = o; if (cut) { const l = x.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = cut; o.connect(l); n = l } n.connect(g); g.connect(p); p.connect(x.destination); o.start(t); o.stop(t + len + .05); return { frequency: { setValueAtTime: (v, a) => o.frequency.setValueAtTime(v, a - off), exponentialRampToValueAtTime: (v, a) => o.frequency.exponentialRampToValueAtTime(v, a - off) } } }
  const whoosh = (t, len = .9, vol = .16, f0 = 300, f1 = 3200) => { const { x, o: off } = at_(t); t -= off; const n = x.createBufferSource(), b = x.createBiquadFilter(), g = x.createGain(); n.buffer = noise; n.loop = true; b.type = 'bandpass'; b.Q.value = .9; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + len); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + len * .55); g.gain.linearRampToValueAtTime(0, t + len); n.connect(b); b.connect(g); g.connect(x.destination); n.start(t); n.stop(t + len) }
  const thud = (t, v = .7) => { const o = voice('sine', 120, t, .6, v); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(38, t + .3); whoosh(t, .12, .1, 900, 300) }
  const pen = t => whoosh(t, .8, .12, 2200, 5200), ding = (t, n = 84, v = .1) => { voice('sine', hz(n), t, 1.4, v); voice('sine', hz(n + 7), t + .07, 1.4, v * .7) }
  // 和弦每 4 拍换一次，120 拍每分钟；第 22 秒拆解开始时进入低音和律动
  const chords = [[50, 57, 62, 66, 69], [47, 54, 59, 62, 69], [43, 50, 59, 62, 66], [45, 52, 57, 61, 64]]
  for (let b = 0, t = 0; t < DUR - 2; b++, t = b * 4) {
    const c = chords[b % 4]; c.slice(1).forEach((n, i) => voice('triangle', hz(n), t, 5.2, .05, 1.2, (i - 1.5) * .4, 1400))
    const busy = t >= 20 && t < 100 || t >= 106; voice('sine', hz(c[0] - 12), t, 3.6, busy ? .2 : .1, .03)
    for (let k = 0; k < 16; k++) { const at = t + k * .25; if (at < 1 || !busy && k % 2) continue; voice('triangle', hz(c[1 + (k * 3 + b) % 4] + 12), at, .5, (k % 4 ? .035 : .06) * (busy ? 1 : .8), .004, k % 2 ? .45 : -.45, 2600) }
    if (busy) for (let k = 0; k < 4; k++) { whoosh(t + k + .5, .05, .05, 6000, 8000); if (!(k % 2)) { const o = voice('sine', 100, t + k, .25, .22); o.frequency.exponentialRampToValueAtTime(44, t + k + .14) } }
  }
  SCENES.slice(1).forEach(([t]) => whoosh(t - .45, .9)); whoosh(4.8, 4, .1, 200, 2600)
  thud(8.9, .5); thud(16.1); thud(16.75, .45); pen(17.3); thud(22.8); [0, 1, 2, 3, 4].forEach(i => whoosh(24.2 + i * .16, .5, .09, 500, 1800)); [0, 1, 2, 3, 4].forEach(i => ding(27.2 + i * 1.9, 74 + i * 2, .06)); [3, 7, 13, 22].forEach((l, i) => thud(43.7 + [.62, 1.1, 1.8, 2.8][i], .28)); pen(51)
  ;[55.6, 59, 61.1].forEach(t => whoosh(t, 1.5, .1, 500, 4000)); thud(64.3, .4); ding(66.4, 81); pen(66.5); thud(77, .8); voice('sawtooth', hz(40), 77, .5, .12, .005, 0, 700)
  pen(86.9); ding(88.6, 86, .13); [92.4, 92.9, 93.3, 93.8, 94.4].forEach(t => voice('square', 900, t, .05, .025)); voice('triangle', hz(57), 95.7, .9, .16); voice('triangle', hz(56), 95.9, .9, .16)
  ;[102.7, 103.85, 105].forEach(t => { voice('sine', hz(62), t, .5, .12); voice('sine', hz(56), t + .13, .6, .12) }); thud(108.2, .45); ding(110.2, 86, .13); whoosh(110.2, 1, .08, 800, 3000); thud(117.1, .9)
  const done = await Promise.all(parts.map(async p => p && [await p.x.startRendering(), p.o * sr])), N = DUR * sr, res = new AudioBuffer({ length: N, numberOfChannels: 2, sampleRate: sr })
  for (const c of [0, 1]) {
    const sum = res.getChannelData(c)
    for (const d of done) if (d) { const y = d[0].getChannelData(c); for (let i = 0, n = Math.min(y.length, N - d[1]); i < n; i++) sum[d[1] + i] += y[i] }
    for (let i = 0; i < N; i++) sum[i] = Math.tanh(sum[i] * 2.2) * .9 * Math.min(1, (N - i) / (4 * sr))   // 柔和限幅，结尾 4 秒淡出
  }
  return res
}
function sync() {
  if (snd.node) { snd.node.onended = null; snd.node.stop(); snd.node = null }
  if (snd.on && playing && snd.buf && seen) { const n = snd.ctx.createBufferSource(); n.buffer = snd.buf; n.connect(snd.ctx.destination); n.start(0, T); snd.t0 = snd.ctx.currentTime - T; snd.node = n }
}
$('snd').onclick = async () => {
  snd.on = !snd.on; $('snd').setAttribute('aria-pressed', snd.on); $('snd').setAttribute('aria-label', snd.on ? '关闭声音' : '打开声音'); $('sicon').setAttribute('d', snd.on ? 'M15.5 8.2a5.4 5.4 0 010 7.6l1.4 1.4a7.4 7.4 0 000-10.4zM18.4 5.3a9.5 9.5 0 010 13.4l1.4 1.4a11.5 11.5 0 000-16.2z' : 'M16 8.5l1.4-1.4 5 5-1.4 1.4zM21 7.1l1.4 1.4-5 5L16 12.1z')
  $('snd').style.opacity = .5; try { snd.ctx ||= new AudioContext(); await snd.ctx.resume(); snd.buf ||= await score() } catch { snd.on = false } $('snd').style.opacity = ''; sync()
}

/* ═══ 启动 ═══ */
$('list').innerHTML = LESSONS.map(l => `<li><span>${l.short}</span><span class="src">${l.file}</span></li>`).join('')
$('rows').innerHTML = LESSONS.map(l => `<div class="row"><div><h3>${l.title}</h3><span class="src">${l.file}</span></div><div><p>${l.why}</p><p class="try">动手：<code>${l.run}</code>${l.say ? '，' + l.say : '，再改坏一处看哪条测试变红'}。</p><button class="go" data-at="${l.at}">看这一幕（${mmss(l.at)}）</button></div></div>`).join('')
CH.forEach(([t, n], i) => { const f = ((CH[i + 1]?.[0] ?? DUR) - t); for (const [p, h] of [['segs', '<i></i>'], ['names', n]]) { const e = document.createElement(p === 'segs' ? 'div' : 'span'); e.style.flex = `${f} 1 0`; e.innerHTML = h; $(p).append(e) } })
$('seek').max = DUR
$('play').onclick = () => setPlay(!playing)
$('seek').oninput = e => seek(+e.target.value)
$('rows').onclick = e => { const b = e.target.closest('.go'); if (b) { film.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); seek(+b.dataset.at + .5); setPlay(true) } }
$('full').onclick = () => (document.fullscreenElement ? document.exitFullscreen() : film.requestFullscreen())?.catch?.(() => {})
let pt = null, moved = 0
cv.onpointerdown = e => { pt = [e.clientX, e.clientY]; moved = 0 }
cv.onpointermove = e => { if (!pt) return; const dx = e.clientX - pt[0], dy = e.clientY - pt[1]; moved += Math.abs(dx) + Math.abs(dy); pt = [e.clientX, e.clientY]; if (moved > 6 && !playing) { drag = [drag[0] - dx * .006, clamp(drag[1] + dy * .004, -.5, 1)]; dirty = true } }
cv.onpointerup = () => { if (pt && moved <= 6) setPlay(!playing); pt = null }; cv.onpointercancel = cv.onpointerleave = () => pt = null
addEventListener('keydown', e => { if (e.target.closest('button,a') || scrollY > innerHeight / 2) return; if (e.code === 'Space') { e.preventDefault(); setPlay(!playing) } else if (e.target.id !== 'seek' && e.key === 'ArrowRight') seek(T + 3); else if (e.target.id !== 'seek' && e.key === 'ArrowLeft') seek(T - 3) })

async function start() {
  const text = [...new Set(document.body.textContent + JSON.stringify([DOC, LESSONS, CUES, CH]) + '年终奖什么时候发800没有出处可以报销一线城市住宿每晚上限演示的回答补助AI')].join('')
  await Promise.race([Promise.all(['900 40px "Noto Serif SC"', '400 40px "Noto Sans SC"', '700 40px "Noto Sans SC"'].map(f => document.fonts.load(f, text))).catch(() => {}), new Promise(r => setTimeout(r, 5000))])
  R = new THREE.WebGLRenderer({ canvas: cv, antialias: true }); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap
  scenes = SCENES.map(([, f]) => Object.assign(f(), { cam_: new THREE.PerspectiveCamera(26, 1, .5, 120) })); scenes.ready = true
  new ResizeObserver(() => { dirty = true }).observe(film)
  new IntersectionObserver(([e]) => { const v = e.isIntersecting; if (v !== seen) { seen = v; last = performance.now(); dirty = true; sync() } }).observe(film)
  if (window.REC) { film.classList.add('rec'); window.film_ = { DUR, frame, score }; return }
  requestAnimationFrame(tick); if (reduce) { seek(31); setPlay(false) } else setPlay(true)
}
if (window.THREE) start().catch(e => { console.error(e); $('body').textContent = '这个浏览器画不出 3D 画面。下面的七件做法可以直接看。' })
else $('body').textContent = '3D 组件没有加载成功，刷新一次试试。下面的七件做法可以直接看。'
}
