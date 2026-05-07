const https = require('https');
const http = require('http');

const LINE_TOKEN = process.env.LINE_TOKEN || 'PASTE_TOKEN_HERE';
const SHEET_ID   = process.env.SHEET_ID   || 'PASTE_SHEET_ID_HERE';
const SHEET_KEY  = process.env.SHEET_KEY  || ''; // Google Service Account Key JSON (optional)

// ── Simple in-memory state (resets on restart, fine for free tier) ──
const states = {};

function getState(uid) {
  return states[uid] || { step: 'MENU', data: {} };
}
function setState(uid, s) {
  states[uid] = s;
}
function clearState(uid) {
  delete states[uid];
}

// ── HTTP Server ──────────────────────────────────────────────
const server = http.createServer((req, res) => {
  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('LINE Bot is running.');
    return;
  }

  if (req.method === 'POST' && req.url === '/webhook') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      // ตอบ 200 ทันที ก่อน process
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));

      try {
        const data = JSON.parse(body);
        (data.events || []).forEach(handleEvent);
      } catch(e) {
        console.error('Parse error:', e.message);
      }
    });
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log('Bot running on port', PORT);
});

// ── Event Router ─────────────────────────────────────────────
function handleEvent(event) {
  try {
    if (event.type === 'follow') {
      sendWelcome(event.replyToken);
    } else if (event.type === 'message' && event.message.type === 'text') {
      handleText(event);
    } else if (event.type === 'postback') {
      const uid = event.source.userId;
      if (event.postback.data === 'MENU') {
        clearState(uid);
        sendWelcome(event.replyToken);
      }
    }
  } catch(e) {
    console.error('handleEvent error:', e.message);
  }
}

// ── Text Handler ─────────────────────────────────────────────
function handleText(event) {
  const uid  = event.source.userId;
  const text = event.message.text.trim();
  const rt   = event.replyToken;
  const state = getState(uid);
  const num  = parseInt(text);

  if (state.step === 'MENU') {
    const intent = (num >= 1 && num <= 6) ? num : detectNLP(text);
    if (intent) route(uid, rt, intent);
    else reply(rt, 'ขออภัยด้วยนะคะ ลองพิมพ์ 1-6 ได้เลยค่ะ\n\n1 ประกันสุขภาพ\n2 ประกันชีวิต\n3 ออมทรัพย์\n4 ภาษี\n5 บำนาญ\n6 ไม่แน่ใจ', ['1','2','3','4','5','6']);
    return;
  }

  const handlers = {
    H1: doH1, H2: doH2, H3: doH3, H4: doH4, H5: doH5,
    L1: doL1, L2: doL2, L3: doL3,
    S1: doS1, S2: doS2, S3: doS3,
    T1: doT1, T2: doT2, T3: doT3,
    P1: doP1, P2: doP2,
  };

  if (handlers[state.step]) {
    handlers[state.step](uid, rt, text, num, state);
    return;
  }

  if (state.step === 'DONE') {
    if (num === 1 || text.includes('สนใจ')) {
      saveLead(uid, state);
      clearState(uid);
      reply(rt, 'ขอบคุณมากเลยนะคะ เจ้าหน้าที่จะติดต่อกลับเร็วๆ นี้ค่ะ\n\nสอบถามโทร 1124 ได้ตลอดนะคะ', []);
    } else {
      clearState(uid);
      sendWelcome(rt);
    }
    return;
  }

  clearState(uid);
  sendWelcome(rt);
}

// ── NLP ──────────────────────────────────────────────────────
function detectNLP(text) {
  if (/(สุขภาพ|โรงพยาบาล|เหมาจ่าย|เจ็บป่วย|ค่าห้อง)/.test(text)) return 1;
  if (/(โรคร้าย|มะเร็ง|ชีวิต|ตลอดชีพ|มรดก|อุบัติ)/.test(text)) return 2;
  if (/(ออม|สะสม|เก็บเงิน|ลูก|การศึกษา)/.test(text)) return 3;
  if (/(ภาษี|ลดหย่อน)/.test(text)) return 4;
  if (/(เกษียณ|บำนาญ)/.test(text)) return 5;
  return null;
}

function route(uid, rt, num) {
  const fns = { 1: startH, 2: startL, 3: startS, 4: startT, 5: startP };
  if (fns[num]) fns[num](uid, rt);
  else reply(rt, 'ตอนนี้มีความกังวลเรื่องอะไรเป็นพิเศษคะ', ['1 กลัวค่ารักษาแพง','2 กังวลโรคร้าย','3 อยากออมเงิน','4 ประหยัดภาษี','5 วางแผนเกษียณ']);
}

// ── Welcome ──────────────────────────────────────────────────
function sendWelcome(rt) {
  reply(rt,
    'สวัสดีค่ะ ยินดีต้อนรับนะคะ\n\nขอสอบถามข้อมูลเบื้องต้นเพื่อแนะนำผลิตภัณฑ์ที่เหมาะสมที่สุดนะคะ\n\nวันนี้สนใจด้านไหนเป็นพิเศษคะ?\n\n1 - ประกันสุขภาพ\n2 - ประกันชีวิต / โรคร้าย\n3 - ออมทรัพย์ / สะสมทรัพย์\n4 - วางแผนภาษี\n5 - บำนาญ / เกษียณ\n6 - ยังไม่แน่ใจ',
    ['1 สุขภาพ','2 ชีวิต','3 ออมทรัพย์','4 ภาษี','5 บำนาญ','6 ไม่แน่ใจ']
  );
}

// ── HEALTH ───────────────────────────────────────────────────
function startH(uid, rt) {
  setState(uid, { step:'H1', data:{ type:'สุขภาพ' } });
  reply(rt, 'ประกันสุขภาพค่ะ\n\nQ1: มีโรคประจำตัวไหมคะ?',
    ['1 ไม่มีเลย','2 ความดัน/ไขมัน','3 เบาหวาน','4 โรคหัวใจ','5 เคยผ่าตัด']);
}
function doH1(uid, rt, text, num, state) {
  if (num === 3 || num === 4) {
    setState(uid, { step:'DONE', data:{ type:'CI' } });
    reply(rt, 'ขอบคุณที่แจ้งนะคะ\n\nประกันสุขภาพเหมาจ่ายทั่วไปมักไม่รับผู้เป็นเบาหวาน/โรคหัวใจค่ะ\n\nแต่ยังมีทางเลือกที่เหมาะสมนะคะ\n- ประกันโรคร้ายแรง\n- ประกันชดเชยรายวัน\n- ประกันผู้สูงอายุ (สมัครง่าย)\n\nสนใจให้ติดต่อกลับไหมคะ?',
      ['1 สนใจ ติดต่อฉัน','2 กลับเมนูหลัก']);
    return;
  }
  state.data.pre = num; state.step = 'H2'; setState(uid, state);
  reply(rt, 'Q2: ต้องการค่าห้องพักผู้ป่วยเท่าไหร่ต่อวันคะ?',
    ['1 3,000 บ/วัน','2 6,000 บ/วัน','3 12,000 บ/วัน','4 ยังไม่แน่ใจ']);
}
function doH2(uid, rt, text, state) {
  const n = parseInt(text);
  state.data.room = n===1?'3,000':n===3?'12,000':'6,000';
  state.data.plan = n===1?'5M':n===3?'30M':'15M';
  state.step = 'H3'; setState(uid, state);
  reply(rt, 'Q3: ขอทราบอายุและเพศด้วยนะคะ\n\nพิมพ์เช่น 35 ชาย หรือ 28 หญิง ค่ะ', []);
}
function doH3(uid, rt, text, num, state) {
  const m = text.match(/\d+/);
  state.data.age = m ? parseInt(m[0]) : 35;
  state.data.gender = text.includes('หญิง') ? 'หญิง' : 'ชาย';
  state.step = 'H4'; setState(uid, state);
  reply(rt, 'Q4: มีสวัสดิการสุขภาพอยู่แล้วไหมคะ?',
    ['1 มีประกันสังคม','2 มีสวัสดิการบริษัท','3 ทั้งสองอย่าง','4 ไม่มีเลย']);
}
function doH4(uid, rt, text, num, state) {
  state.data.welfare = num; state.step = 'H5'; setState(uid, state);
  reply(rt, 'Q5: งบเบี้ยประกันต่อปีประมาณเท่าไหร่คะ?',
    ['1 ไม่เกิน 10,000 บ','2 10,000-20,000 บ','3 20,000-40,000 บ','4 ไม่จำกัด']);
}
function doH5(uid, rt, text, num, state) {
  const d = state.data;
  const hasW = d.welfare && d.welfare <= 3;
  const deduct = hasW ? '30,000' : '0';
  const name = d.plan==='5M'?'Health Fit DD 5 ล้าน':d.plan==='30M'?'Health Fit DD 30 ล้าน':'Health Fit DD 15 ล้าน';
  const feat = d.plan==='5M'?'เหมาจ่าย 5 ล้าน ค่าห้อง 3,000 บ/วัน':d.plan==='30M'?'เหมาจ่าย 30 ล้าน ค่าห้อง 12,000 บ/วัน':'เหมาจ่าย 15 ล้าน ค่าห้อง 6,000 บ/วัน OPD+IPD+โรคร้าย ครบ';
  setState(uid, { step:'DONE', data:d });
  reply(rt,
    'แผนที่เหมาะกับคุณค่ะ\n\n' + name + '\n'
    + 'ค่าห้อง: ' + d.room + ' บ/วัน\n'
    + 'ดีดัก: ' + deduct + ' บาท\n'
    + 'ลดหย่อนภาษีได้สูงสุด 25,000 บาท\n\n'
    + feat + '\n\nสนใจให้เจ้าหน้าที่ติดต่อกลับไหมคะ?',
    ['1 สนใจ ติดต่อฉัน','2 ดูแผนอื่น','3 กลับเมนูหลัก']);
}

// ── LIFE ─────────────────────────────────────────────────────
function startL(uid, rt) {
  setState(uid, { step:'L1', data:{ type:'ชีวิต' } });
  reply(rt, 'ประกันชีวิตค่ะ\n\nQ1: ต้องการความคุ้มครองด้านไหนเป็นหลักคะ?',
    ['1 คุ้มครองชีวิต/ครอบครัว','2 โรคร้ายแรง/มะเร็ง','3 อุบัติเหตุ','4 ผู้สูงอายุ 50+','5 วางแผนมรดก']);
}
function doL1(uid, rt, text, num, state) {
  const p = {1:'life',2:'critical',3:'accident',4:'senior',5:'legacy'};
  state.data.purpose = p[num]||'life'; state.step = 'L2'; setState(uid, state);
  reply(rt, 'Q2: ขอทราบอายุและมีโรคประจำตัวไหมคะ?\n\nพิมพ์เช่น 40 ไม่มีโรค หรือ 55 มีความดัน ค่ะ', []);
}
function doL2(uid, rt, text, state) {
  const m = text.match(/\d+/);
  state.data.age = m ? parseInt(m[0]) : 40;
  state.data.sick = /มี|โรค|ความดัน|ไขมัน/.test(text);
  state.step = 'L3'; setState(uid, state);
  reply(rt, 'Q3: ต้องการทุนประกันประมาณเท่าไหร่คะ?',
    ['1 500,000 บาท','2 1,000,000 บาท','3 2,000,000+ บาท','4 ให้ช่วยคำนวณ']);
}
function doL3(uid, rt, text, num, state) {
  const sums = {1:'500,000',2:'1,000,000',3:'2,000,000+',4:'ตามความเหมาะสม'};
  state.data.sum = sums[num]||'1,000,000';
  const d = state.data;
  let rec = '';
  if (d.purpose==='critical') rec='พร้อมเปย์ 108 โรคร้าย\nคุ้มครอง 108 โรคร้ายทุกระยะ จ่ายสูงสุด 7 เท่า';
  else if (d.purpose==='accident') rec='พี.เอ. รีฟันด์\nคุ้มครองอุบัติเหตุ ไม่เคลมมีเงินคืน';
  else if (d.purpose==='senior'||d.age>=50) rec='สูงวัยไร้กังวล\n50-75 ปี ไม่ตรวจสุขภาพ อยู่ครบรับ 450,000 บาท';
  else if (d.purpose==='legacy') rec='ประกันตลอดชีพ\nวางแผนส่งต่อมรดก';
  else if (d.sick) rec='ไม่มีโรคมีคืน\nไม่ต้องตรวจสุขภาพ มีเงินคืน';
  else rec='ประกันชีวิตตลอดชีพ\nคุ้มครองตลอดชีวิต ลดหย่อนภาษีสูงสุด 100,000 บาท';
  setState(uid, { step:'DONE', data:d });
  reply(rt, 'แผนที่เหมาะกับคุณค่ะ\n\n' + rec + '\nทุนประกัน: ' + d.sum + ' บาท\nลดหย่อนภาษีสูงสุด 100,000 บาท\n\nสนใจให้ติดต่อกลับไหมคะ?',
    ['1 สนใจ ติดต่อฉัน','2 ดูแผนอื่น','3 กลับเมนูหลัก']);
}

// ── SAVING ───────────────────────────────────────────────────
function startS(uid, rt) {
  setState(uid, { step:'S1', data:{ type:'ออมทรัพย์' } });
  reply(rt, 'ออมทรัพย์/สะสมทรัพย์ค่ะ\n\nQ1: เป้าหมายการออมของคุณคืออะไรคะ?',
    ['1 เก็บเงินให้ลูก','2 เก็บเงินก้อน','3 ลดหย่อนภาษี','4 ออมระยะยาว+คุ้มครอง','5 ทุกอย่างรวมกัน']);
}
function doS1(uid, rt, text, num, state) {
  state.data.goal = num; state.step = 'S2'; setState(uid, state);
  reply(rt, 'Q2: ต้องการออมกี่ปีคะ?', ['1 5-8 ปี','2 10-15 ปี','3 20+ ปี','4 ยืดหยุ่น']);
}
function doS2(uid, rt, text, num, state) {
  state.data.period = num; state.step = 'S3'; setState(uid, state);
  reply(rt, 'Q3: งบเบี้ยต่อเดือนประมาณเท่าไหร่คะ?',
    ['1 ไม่เกิน 2,000 บ','2 2,000-5,000 บ','3 5,000-10,000 บ','4 มากกว่า 10,000 บ']);
}
function doS3(uid, rt, text, num, state) {
  const d = state.data;
  let rec = '';
  if (d.goal===1) rec='สมาย คิดส์ (ธนทวี 22/8)\nออมเพื่อลูก จ่าย 8 ปี คุ้มครอง 22 ปี มีเงินทุนการศึกษาคืน';
  else if (d.period===1) rec='มีคืนมีคุ้ม (ธนทวี 1 10/5)\nจ่าย 5 ปี คุ้มครอง 10 ปี มีเงินคืนระหว่างสัญญา';
  else if (d.period===2) rec='แฮปปี้มีเงินใช้ (ธนทวี 2 15/5)\nจ่าย 5 ปี คุ้มครอง 15 ปี ครบสัญญารับ 500%';
  else rec='ออมยาวคุ้มทวีคูณ\nจ่าย 10 ปี รับเงินคืนทุกปี ครบสัญญารับ 110%';
  setState(uid, { step:'DONE', data:d });
  reply(rt, 'แผนที่เหมาะกับคุณค่ะ\n\n' + rec + '\nลดหย่อนภาษีสูงสุด 100,000 บาท\n\nสนใจให้ติดต่อกลับไหมคะ?',
    ['1 สนใจ ติดต่อฉัน','2 ดูแผนอื่น','3 กลับเมนูหลัก']);
}

// ── TAX ──────────────────────────────────────────────────────
function startT(uid, rt) {
  setState(uid, { step:'T1', data:{ type:'ภาษี' } });
  reply(rt, 'วางแผนภาษีค่ะ\n\nQ1: รายได้รวมทั้งปีประมาณเท่าไหร่คะ?\n(พิมพ์ตัวเลขได้เลย เช่น 600000)',
    ['1 ต่ำกว่า 300,000','2 300k-600k','3 600k-1.2M','4 มากกว่า 1.2M']);
}
function doT1(uid, rt, text, state) {
  const n = parseInt(text);
  const imap = {1:200000,2:450000,3:900000,4:1500000};
  state.data.income = (n>=1&&n<=4) ? imap[n] : (parseInt(text.replace(/\D/g,''))||600000);
  state.step = 'T2'; setState(uid, state);
  reply(rt, 'Q2: มีค่าลดหย่อนอะไรบ้างแล้วคะ?',
    ['1 ประกันสังคม','2 ประกันชีวิตอยู่แล้ว','3 RMF/SSF','4 ดอกเบี้ยบ้าน','5 ลูก/พ่อแม่','6 ยังไม่มีอะไร']);
}
function doT2(uid, rt, text, state) {
  state.data.hasLife = /2|ประกันชีวิต/.test(text);
  state.step = 'T3'; setState(uid, state);
  reply(rt, 'Q3: มีประกันชีวิตอยู่แล้วไหมคะ? เบี้ยต่อปีเท่าไหร่คะ?\n(พิมพ์ 0 ถ้าไม่มีค่ะ)', []);
}
function doT3(uid, rt, text, state) {
  const existing = parseInt(text.replace(/\D/g,''))||0;
  const inc = state.data.income;
  const net = Math.max(0, inc - Math.min(inc*0.5,100000) - 60000 - 9000 - Math.min(existing,100000));
  let tax = 0;
  if (net>150000) tax+=Math.min(net-150000,150000)*0.05;
  if (net>300000) tax+=Math.min(net-300000,200000)*0.10;
  if (net>500000) tax+=Math.min(net-500000,250000)*0.15;
  if (net>750000) tax+=Math.min(net-750000,250000)*0.20;
  if (net>1000000) tax+=(net-1000000)*0.25;
  tax = Math.round(tax);
  const rate = net<=150000?'0%':net<=300000?'5%':net<=500000?'10%':net<=750000?'15%':net<=1000000?'20%':'25%';
  const rn = parseInt(rate)||0;
  const canBuy = 25000 + Math.max(0, 100000-Math.min(existing,100000));
  const save = Math.round(canBuy*rn/100);
  setState(uid, { step:'DONE', data:state.data });
  reply(rt,
    'สรุปแผนภาษีของคุณค่ะ\n\n'
    + 'รายได้: ' + inc.toLocaleString() + ' บาท/ปี\n'
    + 'เงินได้สุทธิ: ' + net.toLocaleString() + ' บาท\n'
    + 'ภาษีที่ต้องจ่าย: ' + tax.toLocaleString() + ' บาท\n'
    + 'อัตรา Marginal: ' + rate + '\n\n'
    + 'ซื้อประกันเพิ่มได้อีก ' + canBuy.toLocaleString() + ' บาท\n'
    + 'ประหยัดภาษีได้อีก ~' + save.toLocaleString() + ' บาท\n\n'
    + 'สนใจให้แนะนำแผนลดหย่อนไหมคะ?',
    ['1 สนใจ แนะนำแผนเลย','2 กลับเมนูหลัก']);
}

// ── PENSION ──────────────────────────────────────────────────
function startP(uid, rt) {
  setState(uid, { step:'P1', data:{ type:'บำนาญ' } });
  reply(rt, 'บำนาญ/เกษียณค่ะ\n\nQ1: ต้องการเริ่มรับเงินบำนาญตอนอายุเท่าไหร่คะ?',
    ['1 อายุ 55 ปี','2 อายุ 60 ปี','3 อายุ 65 ปี']);
}
function doP1(uid, rt, text, num, state) {
  state.data.retireAge = num===1?55:num===3?65:60;
  state.step = 'P2'; setState(uid, state);
  reply(rt, 'Q2: ต้องการรับเงินบำนาญเดือนละเท่าไหร่คะ?',
    ['1 10,000-20,000 บ/เดือน','2 20,000-50,000 บ/เดือน','3 50,000+ บ/เดือน','4 ให้ช่วยคำนวณ']);
}
function doP2(uid, rt, text, num, state) {
  const d = state.data;
  const name = num>=3?'ชีวิตหลังเกษียณ':'เกษียณสุข';
  const feat = num>=3
    ? 'จ่ายเบี้ย 10 ปี รับบำนาญสูงสุด 25%/ปี ถึงอายุ 99 ปี'
    : 'รับบำนาญ 12%/ปี ตั้งแต่อายุ ' + d.retireAge + '-85 ปี';
  setState(uid, { step:'DONE', data:d });
  reply(rt,
    'แผนบำนาญที่เหมาะกับคุณค่ะ\n\n' + name + '\n'
    + 'เริ่มรับบำนาญ: อายุ ' + d.retireAge + ' ปี\n'
    + feat + '\n'
    + 'ลดหย่อนภาษีกลุ่มบำนาญ สูงสุด 200,000 บาท\n\n'
    + 'สนใจให้ติดต่อกลับไหมคะ?',
    ['1 สนใจ ติดต่อฉัน','2 ดูแผนอื่น','3 กลับเมนูหลัก']);
}

// ── Save Lead ─────────────────────────────────────────────────
function saveLead(uid, state) {
  // บันทึก log ไว้ใน console ก่อน (ดูได้ใน Render logs)
  console.log('LEAD:', JSON.stringify({ uid, data: state.data, time: new Date().toISOString() }));
  // TODO: เชื่อม Google Sheets ผ่าน Apps Script Web App แยกต่างหาก
}

// ── Reply Helper ──────────────────────────────────────────────
function reply(replyToken, text, quickItems) {
  const msg = { type: 'text', text };
  if (quickItems && quickItems.length > 0) {
    msg.quickReply = {
      items: quickItems.slice(0,13).map(label => ({
        type: 'action',
        action: { type: 'message', label: label.substring(0,20), text: label }
      }))
    };
  }
  const body = JSON.stringify({ replyToken, messages: [msg] });
  const options = {
    hostname: 'api.line.me',
    path: '/v2/bot/message/reply',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + LINE_TOKEN,
      'Content-Length': Buffer.byteLength(body)
    }
  };
  const req = https.request(options, res => {
    let d = '';
    res.on('data', c => d += c);
    res.on('end', () => { if(res.statusCode !== 200) console.error('LINE reply error:', res.statusCode, d); });
  });
  req.on('error', e => console.error('Request error:', e.message));
  req.write(body);
  req.end();
}
