/*
 * SylvaOS local instrument interface and integration entry points.
 */
(() => {
  'use strict';
  const INITIAL_RESERVOIR_ML = 680;
  const BG_THEMES = {
    sage: { label: 'Light Green', bg: '#DCEBDC', topbar: 'rgba(220, 235, 220, 0.88)', border: 'rgba(155, 184, 158, 0.45)', dot: '#8DC293' },
    mint: { label: 'Lighter Green', bg: '#EBF4EC', topbar: 'rgba(235, 244, 236, 0.88)', border: 'rgba(182, 204, 184, 0.45)', dot: '#C2E0C5' },
    sky: { label: 'Light Blue', bg: '#DCEAF3', topbar: 'rgba(220, 234, 243, 0.88)', border: 'rgba(158, 185, 204, 0.45)', dot: '#8EC0DC' },
    stone: { label: 'Warm Stone', bg: '#F2EFE8', topbar: 'rgba(242, 239, 232, 0.88)', border: 'rgba(200, 194, 181, 0.5)', dot: '#DCD5C7' },
    lavender: { label: 'Soft Lavender', bg: '#EAE4F2', topbar: 'rgba(234, 228, 242, 0.88)', border: 'rgba(182, 171, 200, 0.45)', dot: '#BFAEDB' }
  };

  const $ = (id) => document.getElementById(id);
  function applyTheme(themeId,persist=true){
    const selectedTheme=BG_THEMES[themeId]?themeId:'sage';
    const theme=BG_THEMES[themeId]||BG_THEMES.sage;
    document.documentElement.style.setProperty('--paper',theme.bg);
    document.documentElement.style.setProperty('--topbar-bg',theme.topbar);
    document.documentElement.style.setProperty('--topbar-border',theme.border);
    document.querySelector('meta[name="theme-color"]').content=theme.bg;
    $('active-theme-dot').style.backgroundColor=theme.dot;
    document.querySelectorAll('.theme-swatch').forEach(swatch=>swatch.setAttribute('aria-checked',String(swatch.dataset.theme===selectedTheme)));
    if(persist){try{localStorage.setItem('sylvaos-bg-theme',themeId);}catch{}}
  }
  function initThemePicker(){
    const picker=$('theme-picker'),trigger=$('btn-theme-picker'),menu=$('theme-menu');
    trigger.addEventListener('click',event=>{event.stopPropagation();menu.hidden=!menu.hidden;trigger.setAttribute('aria-expanded',String(!menu.hidden));});
    menu.querySelectorAll('.theme-swatch').forEach(swatch=>swatch.addEventListener('click',()=>{applyTheme(swatch.dataset.theme,true);menu.hidden=true;trigger.setAttribute('aria-expanded','false');}));
    const closeMenu=()=>{menu.hidden=true;trigger.setAttribute('aria-expanded','false');};
    document.addEventListener('click',event=>{if(!picker.contains(event.target))closeMenu();});
    document.addEventListener('keydown',event=>{if(event.key==='Escape')closeMenu();});
    let savedTheme='sage';try{savedTheme=localStorage.getItem('sylvaos-bg-theme')||'sage';}catch{}
    applyTheme(savedTheme,false);
  }
  const chartCanvas = $('telemetry-chart');
  const logBox = $('serial-log');
  const tank = $('water-tank-widget');
  const waterCanvas = $('water-canvas');
  const waterCtx = waterCanvas.getContext('2d');
  const pixelRatio = Math.max(1, window.devicePixelRatio || 1);
  waterCanvas.width = 220 * pixelRatio;
  waterCanvas.height = 280 * pixelRatio;
  waterCtx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  const ring = $('led-ring-widget');
  const ringSvg = $('led-ring-svg');
  const webcamVideo = $('webcam-video');
  const visionCanvas = $('cv-canvas');
  const visionCtx = visionCanvas.getContext('2d');
  const analysisCanvas = document.createElement('canvas');
  analysisCanvas.width=320;analysisCanvas.height=180;
  const analysisCtx=analysisCanvas.getContext('2d',{willReadFrequently:true});
  const callbacks = new Set();
  const HOBBY_PROFILES = {
    terrarium: { id: 'terrarium', label: 'Terrarium', species: 'Terrarium Foliage Specimen', threshold: 440, careNote: 'Closed glass moss & foliage art: keep substrate steadily damp (target 440 ADC) with soft indirect light (150–200 lx) to prevent mold or dry edges.' },
    bonsai: { id: 'bonsai', label: 'Bonsai', species: 'Miniature Bonsai Specimen', threshold: 480, careNote: 'Shallow bonsai trays dry out quickly: maintain a higher 480 ADC dryness trigger and monitor topsoil wetness closely to protect fine feeder roots.' },
    flowers: { id: 'flowers', label: 'Pressed Flowers', species: 'Pressing & Floral Specimen', threshold: 390, careNote: 'Vibrant blooms for flower pressing: allow gentle dry-down to 390 ADC between waterings to keep stems crisp and preserve vivid petal pigment.' },
    dye_herbs: { id: 'dye_herbs', label: 'Natural Dye Herbs', species: 'Botanical Dye Herb', threshold: 455, careNote: 'Pigment-rich herbs for natural fabric dyeing: steady hydration above 455 ADC supports dense leaf canopy and higher natural dye concentration.' },
    other: { id: 'other', label: 'Other', species: 'Custom Plant Specimen', threshold: null, isCustom: true, careNote: "Don't see your plant listed? Drag the Dryness Trigger Threshold slider below to set your own watering point, or click Analyze Plant with AI to auto-calibrate." }
  };
  let activeProfile = HOBBY_PROFILES.terrarium;
  const state = { moisture: null, temp: null, light: null, threshold: 420, autoMode: false, growLight: false, volume: 0, reservoir: INITIAL_RESERVOIR_ML };
  const chartData = { labels: [], moisture: [], health: [] };
  const telemetryHistory=[];
  let telemetryChart = null;
  let pourTimer = null;
  let pourSettleTimer = null;
  let simulationTimer = null;
  let currentFillPct = 0;
  let waveAmp = 2.8;
  let targetFillPct = 0;
  let pourUntil = 0;
  let splashDrops = [];
  let ripples = [];
  let airBubbles = [];
  let bubbles = Array.from({length:5},()=>({x:60+Math.random()*100,y:80+Math.random()*130,r:1.5+Math.random()*2,s:.15+Math.random()*.3}));
  let cameraStream=null, wateringActive=false, wateringFallback=null, lastVisionAt=0;
  let serialPort=null, serialReader=null, serialReadTask=null, serialWriter=null, wateringRamp=null, serialClosing=false, serialDisconnectHandler=null;
  let telemetryActive=false;
  let wateringMode=null;
  let leafHealth=null, canopyCoverage=null, topsoilWetness=null;
  let baseMoisture=null,lastChartSample=0;
  let journalEntries = [];
  let totalJournalCount = 0;
  let snapshotResetTimer = null;

  const clamp = (value, min, max) => value == null || !Number.isFinite(Number(value)) ? null : Math.max(min, Math.min(max, Number(value)));
  const hasNumber = value => value!==undefined&&value!==null&&String(value).trim()!==''&&Number.isFinite(Number(value));
  const syncReservoir = () => { state.reservoir=Math.max(0,INITIAL_RESERVOIR_ML-state.volume);$('tank-reservoir').textContent=String(state.reservoir);$('stat-volume').innerHTML=`${state.volume} <small>mL</small>`; };
  const notifyAction = (type, value) => {
    const detail = { type, value, state: { ...state } };
    callbacks.forEach((callback) => {
      try { callback(detail); } catch (error) { console.error('[PlantBridge] control callback failed', error); }
    });
  };

  function appendLog(message) {
    if (!logBox) return;
    const row = document.createElement('div');
    row.className = 'log-entry';
    const time = document.createElement('time');
    time.textContent = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date());
    const text = document.createElement('span');
    text.textContent = String(message);
    row.append(time, text);
    logBox.append(row);
    logBox.scrollTop = logBox.scrollHeight;
    while (logBox.children.length > 80) logBox.firstElementChild.remove();
  }

  function renderJournal(){
    const grid=$('journal-grid');if(!grid)return;grid.replaceChildren();
    if(!journalEntries.length){const empty=document.createElement('div');empty.className='journal-empty';empty.textContent='Start Camera and click Save Snapshot to record visual growth progress.';grid.append(empty);$('journal-count').textContent='0 entries';return;}
    journalEntries.slice(0,4).forEach(entry=>{
      const item=document.createElement('article');item.className='journal-item';
      const thumb=document.createElement('div');thumb.className='journal-thumb';
      const img=document.createElement('img');img.src=entry.img;img.alt=`${entry.profile} growth snapshot`;
      const pill=document.createElement('span');pill.className='journal-pill';pill.textContent=entry.profile;
      thumb.append(img,pill);
      const meta=document.createElement('div');meta.className='journal-meta';
      const time=document.createElement('span');time.className='journal-time';time.textContent=entry.time;
      const stats=document.createElement('span');stats.className='journal-stats';stats.textContent=`${entry.health} health · ${entry.moisture} ADC`;
      meta.append(time,stats);item.append(thumb,meta);grid.append(item);
    });
    $('journal-count').textContent=`${totalJournalCount} entries`;
  }

  async function sendSerial(line){if(!serialWriter)return;try{await serialWriter.write(new TextEncoder().encode(`${line}\n`));appendLog(`[TX] ${line}`)}catch(error){appendLog(`[SERIAL] Write failed: ${error.message}`)}}
  function dispatchControl(line,localMessage){if(serialWriter){sendSerial(line);return;}appendLog(`[Local] ${localMessage} (connect micro:bit to sync hardware).`);}
  function updateConnectionStatus(){const connected=Boolean(serialWriter);document.body.classList.toggle('is-serial-connected',connected);$('btn-connect-serial').innerHTML=connected?'<i class="connected-dot"></i>Disconnect micro:bit':'Connect micro:bit';$('hw-status-pill').innerHTML=connected?'<i></i> MICRO:BIT V2 · 115200 BAUD':'<i></i> USB SERIAL: STANDBY';updateTelemetryStatus();}
  function updateTelemetryStatus(){const status=serialWriter?'LIVE':telemetryActive?'SIMULATED':'STANDBY';document.querySelector('.chart-status').innerHTML=`<i></i> ${status}`;}
  async function connectSerial(){
    if(!('serial'in navigator)){appendLog('[SERIAL] Web Serial requires Chrome on a secure origin.');return;}
    const button=$('btn-connect-serial');button.disabled=true;
    try{serialPort=await navigator.serial.requestPort();await serialPort.open({baudRate:115200});serialWriter=serialPort.writable.getWriter();document.body.classList.add('is-serial-connected');if(telemetryActive)setTelemetryActive(false);updateConnectionStatus();appendLog('[SERIAL] micro:bit linked at 115200 baud.');const activePort=serialPort;serialDisconnectHandler=event=>{const disconnectedPort=event.port||event.target;if(disconnectedPort===activePort||disconnectedPort===navigator.serial)disconnectSerial(true);};navigator.serial.addEventListener('disconnect',serialDisconnectHandler);activePort.addEventListener('disconnect',serialDisconnectHandler);serialReadTask=readSerial();}
    catch(error){appendLog(`[SERIAL] Connection failed: ${error.message}`);if(serialPort)await disconnectSerial(false);}
    finally{button.disabled=false;}
  }
  async function disconnectSerial(external=false){
    if(serialClosing)return;serialClosing=true;const port=serialPort,reader=serialReader,writer=serialWriter;serialReader=null;serialWriter=null;serialPort=null;
    try{if(reader)await reader.cancel();}catch{}
    try{await serialReadTask;}catch{}serialReadTask=null;
    try{if(writer){await writer.close();}}catch{}finally{try{writer?.releaseLock();}catch{}}
    if(serialDisconnectHandler&&'serial'in navigator)navigator.serial.removeEventListener('disconnect',serialDisconnectHandler);
    if(serialDisconnectHandler&&port)port.removeEventListener('disconnect',serialDisconnectHandler);
    serialDisconnectHandler=null;
    if(port&&!external){try{await port.close();}catch(error){appendLog(`[SERIAL] Port close warning: ${error.message}`);}}
    document.body.classList.remove('is-serial-connected');if(wateringMode==='hardware'){clearTimeout(wateringFallback);wateringMode=null;pourUntil=0;setWateringUi(false);appendLog('[Pump] Watering display stopped because the serial link closed.');}resetSensorReadouts();updateConnectionStatus();serialClosing=false;
    appendLog(external?'[SERIAL] micro:bit disconnected.':'[SERIAL] micro:bit disconnected cleanly.');
  }
  async function readSerial(){
    if(!serialPort?.readable)return;const reader=serialPort.readable.getReader();serialReader=reader;const decoder=new TextDecoder();let pending='';
    try{while(true){const {value,done}=await reader.read();pending+=decoder.decode(value||new Uint8Array(),{stream:!done});if(done){if(pending.trim())parseSerial(pending.trim());break;}const rows=pending.split(/\r?\n/);pending=rows.pop();for(const row of rows)if(row.trim())parseSerial(row.trim());}}
    catch(error){if(!serialClosing)appendLog(`[SERIAL] Read ended: ${error.message}`);}
    finally{if(serialReader===reader)serialReader=null;try{reader.releaseLock();}catch{}}
  }
  function resetSensorReadouts(){state.moisture=null;state.temp=null;state.light=null;baseMoisture=null;updateRing(null);setWaterLevel(null);$('stat-temp').innerHTML='-- <small>°C</small>';$('stat-light').innerHTML='-- <small>lx</small>';updateLiveSafety();}
  function applySensorValues({moisture,temp,light,threshold,autoMode}={}){
    let changed=false;
    if(hasNumber(moisture)){state.moisture=clamp(moisture,0,1023);baseMoisture=state.moisture;updateRing(state.moisture);setWaterLevel(state.moisture);changed=true;}
    if(hasNumber(temp)){state.temp=Number(temp);$('stat-temp').innerHTML=`${state.temp.toFixed(1)} <small>°C</small>`;changed=true;}
    if(hasNumber(light)){state.light=Number(light);$('stat-light').innerHTML=`${Math.round(state.light)} <small>lx</small>`;changed=true;}
    if(hasNumber(threshold)){state.threshold=clamp(threshold,150,850);$('slider-threshold').value=String(state.threshold);$('label-threshold').textContent=String(state.threshold);}
    if(autoMode!==undefined){state.autoMode=/^(1|true|auto)$/i.test(String(autoMode));$('mode-label').textContent=state.autoMode?'AUTO':'MANUAL';$('btn-toggle-mode').setAttribute('aria-pressed',String(state.autoMode));}
    updateLiveSafety();if(changed)maybeAddTelemetryPoint(1000);
  }
  function parseSerial(line){
    if(line.startsWith('DATA:')){const [moisture,temp,light,threshold,autoMode]=line.slice(5).split(',');applySensorValues({moisture,temp,light,threshold,autoMode});return;}
    if(line.startsWith('MOISTURE:')){applySensorValues({moisture:line.slice(9)});return;}
    if(/^\d{1,4}$/.test(line)){const value=Number(line);if(value>=0&&value<=1023){applySensorValues({moisture:value});return;}}
    if(line==='EVENT:WATER_START'){appendLog('[RX] EVENT:WATER_START');startHardwareWatering();return;}
    if(line==='EVENT:WATER_STOP'){appendLog('[RX] EVENT:WATER_STOP');finishHardwareWatering(true);return;}
    if(line==='ACK:LOCKOUT'){appendLog('[RX] ACK:LOCKOUT');clearTimeout(wateringFallback);clearInterval(wateringRamp);wateringMode=null;pourUntil=0;setWateringUi(false);return;}
    if(line.startsWith('ACK:'))appendLog(`[RX] ${line}`);
  }

  function setWaterLevel(moisture, duration = 1050) {
    const value = clamp(moisture, 0, 1023);
    targetFillPct=value===null?0:value/1023;
    $('tank-moisture').textContent = value===null?'--':String(Math.round(value));
  }
  function updateLiveSafety(){if(state.moisture===null){$('stat-interlock').textContent='STANDBY';$('stat-interlock').style.color='var(--muted)';const dot=document.querySelector('.interlock-dot');if(dot)dot.style.background='#999e91';$('stat-countdown').textContent=wateringActive?'WATERING':'--';return;}const locked=state.moisture>780;$('stat-interlock').textContent=locked?'LOCKOUT · SATURATED':'ACTIVE · SAFE';$('stat-interlock').style.color=locked?'#c4512d':'#1e5631';const dot=document.querySelector('.interlock-dot');if(dot)dot.style.background=locked?'#c4512d':'#24a35a';if(wateringActive)$('stat-countdown').textContent='WATERING';else if(locked)$('stat-countdown').textContent='PAUSED';else{const units=Math.max(0,state.moisture-state.threshold);if(units<=10)$('stat-countdown').textContent='SOON';else{const mins=Math.round(units/18*60);$('stat-countdown').textContent=`${Math.floor(mins/60)}h ${String(mins%60).padStart(2,'0')}m`;}}}

  function drawWater(now){
    const c=waterCtx,w=220,h=280,t=now/1000;if(!c)return;
    c.clearRect(0,0,w,h);currentFillPct+=(targetFillPct-currentFillPct)*.035;if(Math.abs(targetFillPct-currentFillPct)<.0001)currentFillPct=targetFillPct;
    waveAmp+=((pourUntil>now?6.5:2.8)-waveAmp)*.08;
    const vessel={x:48,y:28,w:124,h:232,r:16};
    const top=vessel.y+vessel.h*(1-currentFillPct);
    const impactY=top+Math.cos(110*.044-t*3.1)*waveAmp;
    c.save();c.beginPath();c.roundRect(vessel.x,vessel.y,vessel.w,vessel.h,[10,10,18,18]);c.clip();
    if(currentFillPct>.001){
      c.fillStyle='#1b7a9e';c.globalAlpha=.55;c.beginPath();c.moveTo(48,260);
      for(let x=48;x<=172;x+=3)c.lineTo(x,top+Math.sin(x*.052+t*2.4)*(waveAmp*.85));c.lineTo(172,260);c.closePath();c.fill();
      c.globalAlpha=.85;c.fillStyle='#2fa4ce';c.beginPath();c.moveTo(48,260);
      for(let x=48;x<=172;x+=3)c.lineTo(x,top+Math.cos(x*.044-t*3.1)*waveAmp);c.lineTo(172,260);c.closePath();c.fill();c.globalAlpha=1;
      bubbles.forEach(b=>{b.y-=b.s;if(b.y<top+8)b.y=256;c.beginPath();c.arc(b.x,b.y,b.r,0,Math.PI*2);c.fillStyle='#d8f3f6a0';c.fill()});
    }
    if(pourUntil>now){
      if(Math.random()<.55)splashDrops.push({x:110,y:impactY,vx:(Math.random()-.5)*3.2,vy:-1.8-Math.random()*2.2,r:1.3+Math.random()*.8,life:1});
      if(Math.random()<.22)ripples.push({r:2,a:.65});
      if(Math.random()<.3)airBubbles.push({x:110+(Math.random()-.5)*28,y:impactY+14,r:1.2+Math.random()*1.2,vx:(Math.random()-.5)*.2,vy:-.25-Math.random()*.3,a:.68});
    }
    splashDrops.forEach(d=>{d.x+=d.vx;d.y+=d.vy;d.vy+=.18;d.life-=.035;c.globalAlpha=Math.max(0,d.life);c.beginPath();c.arc(d.x,d.y,d.r,0,Math.PI*2);c.fillStyle='#a9e7f5';c.fill()});
    c.globalAlpha=1;
    ripples.forEach(r=>{r.r=Math.min(26,r.r+.55);r.a-=.012;c.beginPath();c.ellipse(110,impactY+1,r.r,r.r*.28,0,0,Math.PI*2);c.strokeStyle=`rgba(220,250,255,${Math.max(0,r.a)})`;c.lineWidth=1.2;c.stroke()});
    airBubbles.forEach(b=>{b.x+=b.vx;b.y+=b.vy;if(b.y<top+10)b.a-=.045;c.globalAlpha=Math.max(0,b.a);c.beginPath();c.arc(b.x,b.y,b.r,0,Math.PI*2);c.fillStyle='#d8f3f6';c.fill()});
    c.globalAlpha=1;
    splashDrops=splashDrops.filter(d=>d.life>0&&d.x>vessel.x+2&&d.x<vessel.x+vessel.w-2&&d.y>vessel.y+4&&d.y<vessel.y+vessel.h-2);
    ripples=ripples.filter(r=>r.a>0&&r.r<26);
    airBubbles=airBubbles.filter(b=>b.a>0&&b.y>top+2);
    c.restore();
    c.fillStyle='#83918a';c.strokeStyle='#83918a';c.lineWidth=2.2;c.beginPath();c.roundRect(103,8,14,10,2);c.fill();c.fillRect(108,17,4,4);
    if(pourUntil>now){
      const endY=Math.max(20,impactY+4),span=Math.max(1,endY-20),left=[],right=[];
      for(let y=20;y<=endY;y+=3){const p=(y-20)/span,center=110+Math.sin(y*.09-t*18)*1.1,width=5-1.8*p;left.push([center-width/2,y]);right.push([center+width/2,y]);}
      const p=(endY-20)/span,center=110+Math.sin(endY*.09-t*18)*1.1,width=5-1.8*p;left.push([center-width/2,endY]);right.push([center+width/2,endY]);
      c.beginPath();c.moveTo(left[0][0],left[0][1]);left.forEach(point=>c.lineTo(point[0],point[1]));right.reverse().forEach(point=>c.lineTo(point[0],point[1]));c.closePath();c.globalAlpha=.9;c.fillStyle='#2FA4CE';c.fill();
      c.beginPath();left.forEach((point,i)=>i?c.lineTo(point[0]+.65,point[1]):c.moveTo(point[0]+.65,point[1]));c.strokeStyle='rgba(225,248,255,.7)';c.lineWidth=1.2;c.lineCap='round';c.stroke();c.globalAlpha=1;
    }
    c.beginPath();c.roundRect(vessel.x,vessel.y,vessel.w,vessel.h,[10,10,18,18]);c.fillStyle='rgba(255,255,255,.18)';c.fill();c.strokeStyle='#9baaa2';c.lineWidth=1.3;c.stroke();
    c.fillStyle='#606b65';c.font='10px JetBrains Mono';[800,600,400,200].forEach(v=>{let y=vessel.y+vessel.h*(1-v/1023);c.fillText(String(v),8,y+3);c.beginPath();c.moveTo(35,y);c.lineTo(48,y);c.strokeStyle='#9baaa2';c.stroke()});
    c.strokeStyle='rgba(255,255,255,.85)';c.lineWidth=3;c.beginPath();c.moveTo(55,35);c.lineTo(55,250);c.stroke();
    const thresholdY=vessel.y+vessel.h*(1-state.threshold/1023);c.save();c.setLineDash([4,3]);c.strokeStyle='#C4512D';c.lineWidth=1.4;c.beginPath();c.moveTo(vessel.x,thresholdY);c.lineTo(vessel.x+vessel.w,thresholdY);c.stroke();c.setLineDash([]);c.fillStyle='#C4512D';c.font='8px JetBrains Mono';c.fillText('TRIG',174,thresholdY+3);c.restore();
    requestAnimationFrame(drawWater);
  }

  function drawCover(ctx,source,w,h){const sw=source.videoWidth||source.naturalWidth||0,sh=source.videoHeight||source.naturalHeight||0;if(!sw||!sh)return false;const scale=Math.max(w/sw,h/sh),cw=w/scale,ch=h/scale,sx=(sw-cw)/2,sy=(sh-ch)/2;ctx.drawImage(source,sx,sy,cw,ch,0,0,w,h);return true}
  function rgbHsv(r,g,b){r/=255;g/=255;b/=255;const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;let h=0;if(d){if(max===r)h=60*(((g-b)/d)%6);else if(max===g)h=60*((b-r)/d+2);else h=60*((r-g)/d+4)}if(h<0)h+=360;return[h,max?d/max:0,max]}
  function visionFrame(now){requestAnimationFrame(visionFrame);if(!cameraStream||webcamVideo.readyState<2||now-lastVisionAt<33)return;lastVisionAt=now;
    try{
      if(!drawCover(analysisCtx,webcamVideo,320,180))return;
      const frame=analysisCtx.getImageData(0,0,320,180),pixels=frame.data,step=2,samples=(320/step)*(180/step);
      let minX=320,minY=180,maxX=0,maxY=0,green=0,healthy=0,soil=0,soilLuma=0;
      for(let y=0;y<180;y+=step)for(let x=0;x<320;x+=step){const i=(y*320+x)*4,[h,s,v]=rgbHsv(pixels[i],pixels[i+1],pixels[i+2]);if(h>=45&&h<=170&&s>.14&&v>.14){green++;if(h>=68)healthy++;minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);}}
      visionCtx.clearRect(0,0,320,180);visionCtx.drawImage(analysisCanvas,0,0);visionCtx.fillStyle='rgba(0,0,0,.42)';visionCtx.fillRect(0,0,320,180);
      if(green<=40){leafHealth=null;canopyCoverage=0;topsoilWetness=null;visionCtx.fillStyle='#fff';visionCtx.font='12px sans-serif';visionCtx.textAlign='center';visionCtx.fillText('No foliage detected',160,94);visionCtx.textAlign='left';$('stat-vitality').innerHTML='--<small>%</small>';$('stat-canopy').innerHTML='0.0<small>%</small>';$('stat-soil-cv').innerHTML='--<small>%</small>';return;}
      const pad={left:Math.max(0,minX-22),top:Math.max(0,minY-22),right:Math.min(319,maxX+22),bottom:Math.min(179,maxY+22)};
      for(let y=0;y<180;y+=step)for(let x=0;x<320;x+=step){const i=(y*320+x)*4,[h,s,v]=rgbHsv(pixels[i],pixels[i+1],pixels[i+2]);if(h>=68&&h<=170&&s>.14&&v>.14){visionCtx.fillStyle='rgba(30,168,92,.62)';visionCtx.fillRect(x,y,step,step);}else if(h>=45&&h<68&&s>.14&&v>.14){visionCtx.fillStyle='rgba(234,179,8,.65)';visionCtx.fillRect(x,y,step,step);}else if(x>=pad.left&&x<=pad.right&&y>=pad.top&&y<=pad.bottom&&v<.42&&s<.5){soil++;const luma=(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])/255;soilLuma+=luma;visionCtx.fillStyle=`rgba(47,164,206,${.22+(.42*(1-luma))})`;visionCtx.fillRect(x,y,step,step);}}
      visionCtx.strokeStyle='#1ea85c';visionCtx.lineWidth=1;visionCtx.strokeRect(minX,minY,maxX-minX,maxY-minY);visionCtx.fillStyle='#1ea85c';visionCtx.font='9px monospace';visionCtx.fillText('CANOPY ROI',minX,Math.max(12,minY-4));visionCtx.fillStyle='#16211dcc';visionCtx.fillRect(0,160,320,20);visionCtx.fillStyle='#fff';visionCtx.font='8px sans-serif';visionCtx.fillText('Emerald: Healthy Leaf · Amber: Stress · Blue: Moisture Map',5,173);
      const rawHealth=healthy/green*100;leafHealth=Number.isFinite(leafHealth)?leafHealth*.85+rawHealth*.15:rawHealth;canopyCoverage=green/samples*100;topsoilWetness=soil?100-(soilLuma/soil)*100:null;$('stat-vitality').innerHTML=`${leafHealth.toFixed(1)}<small>%</small>`;$('stat-canopy').innerHTML=`${canopyCoverage.toFixed(1)}<small>%</small>`;$('stat-soil-cv').innerHTML=soil?`${topsoilWetness.toFixed(1)}<small>%</small>`:'--<small>%</small>';$('cv-placeholder').classList.add('is-hidden');
    }catch(error){visionCtx.clearRect(0,0,320,180);visionCtx.fillStyle='#fff';visionCtx.font='12px sans-serif';visionCtx.textAlign='center';visionCtx.fillText('Camera frame unavailable',160,94);visionCtx.textAlign='left';leafHealth=null;canopyCoverage=null;topsoilWetness=null;$('stat-vitality').innerHTML='--<small>%</small>';$('stat-canopy').innerHTML='--<small>%</small>';$('stat-soil-cv').innerHTML='--<small>%</small>';}
  }
  function updateClock(){if(!cameraStream)return;const d=new Date();$('cam-clock').textContent=`${[d.getHours(),d.getMinutes(),d.getSeconds()].map(n=>String(n).padStart(2,'0')).join(':')} · 30 FPS`;}
  async function analyzePlant(){
    const button=$('btn-analyze-ai'),out=$('ai-output'),apiKey=$('input-gemini-key').value.trim();button.disabled=true;
    const cameraReady=Boolean(cameraStream&&webcamVideo.readyState>=2),sensorsReady=state.moisture!==null;
    out.textContent='Analyzing available camera and sensor data...';let result=null,snapshot=null,geminiSucceeded=false;
    if(cameraReady){try{if(drawCover(analysisCtx,webcamVideo,320,180))snapshot=analysisCanvas.toDataURL('image/jpeg',.82).split(',')[1];}catch(error){appendLog(`[AI] Camera snapshot unavailable (${error.message}).`);}}
    const cameraAvailable=Boolean(snapshot);
    if(!cameraAvailable&&!sensorsReady){out.textContent='Connect a micro:bit or start the camera before requesting a botanical checkup.';button.disabled=false;return;}
    try{
      if(apiKey){
        const profilePrompt=activeProfile.isCustom?`Custom plant profile (user threshold ${state.threshold} ADC)`: `${activeProfile.label} (${activeProfile.species}) — target threshold ${activeProfile.threshold} ADC`;
        const prompt=`Return only strict JSON with keys specimen, status (Healthy | Needs Water | Overwatered), diagnosis (exactly 2 concise sentences), recommended_threshold (integer 350-600), grow_light (boolean). Hobby profile: ${profilePrompt}. Data source availability: camera ${cameraAvailable?'active':'unavailable'}, sensor ${sensorsReady?'active':'unavailable'}. Telemetry: soil moisture ${state.moisture===null?'unavailable':`${state.moisture}/1023`}, temperature ${state.temp===null?'unavailable':`${state.temp} C`}, ambient light ${state.light===null?'unavailable':`${state.light} lx`}, leaf health ${leafHealth===null?'unavailable':`${leafHealth.toFixed(1)}%`}, canopy coverage ${canopyCoverage===null?'unavailable':`${canopyCoverage.toFixed(1)}%`}, topsoil wetness ${topsoilWetness===null?'unavailable':`${Math.round(topsoilWetness)}%`}, current threshold ${state.threshold}. Do not invent unavailable readings.`;
        const parts=[{text:prompt}];if(cameraAvailable)parts.push({inline_data:{mime_type:'image/jpeg',data:snapshot}});
        const response=await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contents:[{parts}],generationConfig:{responseMimeType:'application/json'}})});
        if(!response.ok)throw new Error(`HTTP ${response.status} ${response.statusText}`);const payload=await response.json();const raw=payload.candidates?.[0]?.content?.parts?.map(p=>p.text||'').join('')||'';result=JSON.parse(raw.replace(/^```json\s*|\s*```$/g,''));geminiSucceeded=true;
      }
    }catch(error){appendLog(`[AI] Gemini request failed (${error.message}); using local heuristic.`);}
    if(!result){
      const dry=sensorsReady&&state.moisture<state.threshold,wet=sensorsReady&&state.moisture>780;
      const targetThreshold=activeProfile.isCustom?Math.round(clamp(state.threshold,380,520)):activeProfile.threshold,subject=activeProfile.isCustom?'Custom plant':activeProfile.label;
      const measuredHealth=leafHealth===null?'unavailable':`${leafHealth.toFixed(1)}%`,measuredCoverage=canopyCoverage===null?'unavailable':`${canopyCoverage.toFixed(1)}%`,measuredWetness=topsoilWetness===null?'unavailable':`${Math.round(topsoilWetness)}%`;
      let diagnosis;
      if(wet)diagnosis=`${subject} soil sensor reads ${state.moisture}/1023 with ${measuredWetness} topsoil wetness; the saturation interlock is active. Pause irrigation until the sensor reading falls below 780.`;
      else if(dry)diagnosis=`${subject} soil sensor reads ${state.moisture}/1023, below its ${state.threshold} ADC trigger. Watering is recommended; measured optical leaf health is ${measuredHealth}.`;
      else if(cameraAvailable)diagnosis=`The live frame shows ${measuredHealth} optical leaf health and ${measuredCoverage} canopy coverage. Soil moisture telemetry is ${sensorsReady?`${state.moisture}/1023`:'unavailable'}; no unseen sensor readings were assumed.`;
      else diagnosis=`Live soil moisture is ${state.moisture}/1023, temperature ${state.temp===null?'unavailable':`${state.temp} °C`}, and ambient light ${state.light===null?'unavailable':`${Math.round(state.light)} lx`}. Camera vision is unavailable, so leaf health was not estimated.`;
      const localStatus=wet?'Overwatered':dry?'Needs Water':cameraAvailable&&leafHealth!==null?(leafHealth<60?'Needs Water':'Healthy'):'Needs Review';
      result={specimen:activeProfile.species,status:localStatus,diagnosis,recommended_threshold:wet?Math.max(360,targetThreshold-35):targetThreshold,grow_light:state.light!==null&&state.light<140};
      if(!apiKey)appendLog('[AI] Available camera and telemetry evaluated locally.');
    }
    const status=String(result.status||'Needs Review'),recommended=Number(result.recommended_threshold),threshold=Number.isFinite(recommended)?Math.round(clamp(recommended,350,600)):state.threshold,calibrationSupported=sensorsReady||geminiSucceeded;out.replaceChildren();const badge=document.createElement('b');badge.className=`diagnosis-status ${status==='Healthy'?'healthy':status==='Overwatered'?'overwatered':status==='Needs Review'?'review':'dry'}`;badge.textContent=status;const specimen=document.createElement('strong');specimen.textContent=result.specimen||'Plant assessment';const diagnosis=document.createElement('p');diagnosis.textContent=result.diagnosis||'No diagnosis was returned.';const calibrated=document.createElement('span');calibrated.className='calibrated-pill';calibrated.textContent=`${calibrationSupported?'Auto-calibrated threshold':'Profile threshold'} · ${calibrationSupported?threshold:state.threshold}`;out.append(badge,specimen,diagnosis,calibrated);if(calibrationSupported){$('slider-threshold').value=String(threshold);state.threshold=threshold;$('label-threshold').textContent=String(threshold);if(activeProfile.isCustom)$('profile-target').textContent=`CUSTOM · ${threshold} ADC`;updateLiveSafety();appendLog(`[AI] Calibrated dryness threshold -> ${threshold}`);if(serialWriter)sendSerial(`THRESH:${threshold}`);}else appendLog('[AI] Optical frame evaluated; threshold left unchanged because sensor telemetry is unavailable.');if(result.grow_light===true&&state.light!==null&&state.light<140)window.PlantBridge.setGrowLight(true);button.disabled=false;
  }

  function makeRing() {
    if (!ringSvg) return;
    const ns = 'http://www.w3.org/2000/svg';
    for (let i = 0; i < 60; i += 1) {
      const angle = ((i / 60) * Math.PI * 2) - Math.PI / 2;
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', String(110 + Math.cos(angle) * 88));
      dot.setAttribute('cy', String(110 + Math.sin(angle) * 88));
      dot.setAttribute('r', '3.1');
      dot.setAttribute('class', 'ring-led');
      dot.dataset.index = String(i);
      ringSvg.append(dot);
    }
    updateRing(state.moisture);
  }

  function updateRing(moisture) {
    const value=clamp(moisture,0,1023);
    const activeCount=value===null?0:Math.round((value/1023)*60);
    ring.querySelectorAll('.ring-led').forEach((led, index) => {
      led.classList.toggle('is-active', index < activeCount);
    });
    $('ring-moisture').innerHTML = value===null?'--<small>%</small>':`${Math.round((value/1023)*100)}<small>%</small>`;
  }

  function createChart() {
    if (!chartCanvas || typeof window.Chart !== 'function') {
      appendLog('[System] Chart.js unavailable; telemetry slot remains ready.');
      return;
    }
    telemetryChart = new Chart(chartCanvas, {
      type: 'line',
      data: { labels: chartData.labels, datasets: [
        { label: 'Soil moisture', data: chartData.moisture, yAxisID: 'moisture', borderColor: '#1b7a9e', backgroundColor: '#1b7a9e', borderWidth: 1.6, pointRadius: 2, pointHoverRadius: 3, tension: .28 },
        { label: 'Plant health', data: chartData.health, yAxisID: 'health', borderColor: '#1e5631', backgroundColor: '#1e5631', borderWidth: 1.6, pointRadius: 2, pointHoverRadius: 3, tension: .28 }
      ] },
      options: {
        responsive: true, maintainAspectRatio: false, animation: { duration: 350 }, interaction: { mode: 'index', intersect: false },
        plugins: { legend: { display: false }, tooltip: { backgroundColor: '#161a17', titleFont: { family: 'JetBrains Mono', size: 9 }, bodyFont: { family: 'JetBrains Mono', size: 9 }, padding: 8 } },
        scales: {
          x: { grid: { color: '#cfc9bc88', drawTicks: false }, border: { display: false }, ticks: { color: '#777d75', font: { family: 'JetBrains Mono', size: 8 }, maxTicksLimit: 6 } },
          moisture: { type: 'linear', position: 'left', min: 0, max: 1023, grid: { color: '#cfc9bc88', drawTicks: false }, border: { display: false }, ticks: { stepSize: 256, color: '#777d75', padding: 7, font: { family: 'JetBrains Mono', size: 8 } }, title: { display: false } },
          health: { type: 'linear', position: 'right', min: 0, max: 100, grid: { drawOnChartArea: false, drawTicks: false }, border: { display: false }, ticks: { stepSize: 25, color: '#777d75', padding: 7, font: { family: 'JetBrains Mono', size: 8 }, callback: (value) => `${value}%` } }
        }
      }
    });
  }

  function addTelemetryPoint(moisture, vitality) {
    if (moisture === undefined && vitality === undefined) return;
    const label = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date());
    chartData.labels.push(label);
    chartData.moisture.push(moisture === undefined ? null : clamp(moisture, 0, 1023));
    chartData.health.push(vitality == null ? null : clamp(vitality, 0, 100));
    telemetryHistory.push({timestamp:new Date().toISOString(),source:serialWriter?'micro:bit':telemetryActive?'simulation':'PlantBridge',moisture:moisture??state.moisture,health:vitality??leafHealth,temp:state.temp,light:state.light});
    while (chartData.labels.length > 24) {
      chartData.labels.shift(); chartData.moisture.shift(); chartData.health.shift();
    }
    while(telemetryHistory.length>5000)telemetryHistory.shift();
    if (telemetryChart) telemetryChart.update('none');
    const note = document.querySelector('.chart-empty-note');
    if (note && chartData.labels.length) note.style.display = 'none';
  }

  function maybeAddTelemetryPoint(interval){if(performance.now()-lastChartSample<interval)return;lastChartSample=performance.now();addTelemetryPoint(state.moisture,leafHealth);}
  function setTelemetryActive(active){
    if(active&&serialWriter){appendLog('[Sim] Turn off the hardware link before enabling simulation.');return;}
    const wasSimulating=telemetryActive;telemetryActive=Boolean(active);clearInterval(simulationTimer);document.body.classList.toggle('is-simulating',telemetryActive);$('btn-sim-mode').textContent=telemetryActive?'Simulate: ON':'Simulate: OFF';$('btn-sim-mode').setAttribute('aria-pressed',String(telemetryActive));
    if(telemetryActive){
      if(state.moisture===null){state.moisture=495;state.temp=22.6;state.light=174;baseMoisture=state.moisture;updateRing(state.moisture);setWaterLevel(state.moisture);$('stat-temp').innerHTML=`${state.temp.toFixed(1)} <small>°C</small>`;$('stat-light').innerHTML=`${Math.round(state.light)} <small>lx</small>`;updateLiveSafety();}
      lastChartSample=performance.now();appendLog('[Sim] Sensor simulator enabled.');
      simulationTimer=setInterval(()=>{if(serialWriter||!telemetryActive)return;if(!wateringActive){baseMoisture=Math.max(100,(baseMoisture??state.moisture)-.15);state.moisture=Math.round(baseMoisture+(Math.random()*2-1));}state.temp=clamp((state.temp??22.6)+(Math.random()-.5)*.2,22.4,22.9);state.light=clamp((state.light??174)+(Math.random()*4-2),168,180);$('stat-temp').innerHTML=`${state.temp.toFixed(1)} <small>°C</small>`;$('stat-light').innerHTML=`${Math.round(state.light)} <small>lx</small>`;updateRing(state.moisture);setWaterLevel(state.moisture,700);updateLiveSafety();maybeAddTelemetryPoint(0);if(state.moisture<state.threshold&&state.autoMode&&state.moisture<=780&&!wateringActive)startSimulatedWatering(7000);},2000);
    }else{
      if(wateringMode==='sim'){clearInterval(wateringRamp);clearTimeout(wateringFallback);wateringMode=null;pourUntil=0;setWateringUi(false);}
      appendLog('[Sim] Sensor simulator stopped.');
      if(!serialWriter||wasSimulating){state.moisture=null;state.temp=null;state.light=null;baseMoisture=null;updateRing(null);setWaterLevel(null);$('stat-temp').innerHTML='-- <small>°C</small>';$('stat-light').innerHTML='-- <small>lx</small>';updateLiveSafety();}
    }
    $('hw-status-pill').innerHTML=serialWriter?'<i></i> MICRO:BIT V2 · 115200 BAUD':telemetryActive?'<i></i> SIMULATION: ACTIVE':'<i></i> USB SERIAL: STANDBY';updateTelemetryStatus();
  }
  function setWateringUi(active){wateringActive=active;$('btn-water-plant').disabled=active;ring.classList.toggle('is-pumping',active);tank.classList.toggle('is-pouring',active);tank.classList.toggle('has-ripple',active);const label=$('btn-water-plant').querySelectorAll('span')[1];if(label)label.textContent=active?'Watering plant...':'Water plant';updateLiveSafety();}
  function startHardwareWatering(){if(!serialWriter)return;if(wateringMode==='hardware'){clearTimeout(wateringFallback);}else{wateringMode='hardware';setWateringUi(true);appendLog('[Pump] Hardware watering event received.');}pourUntil=performance.now()+7000;wateringFallback=setTimeout(()=>finishHardwareWatering(false),7000);}
  function finishHardwareWatering(confirmed){if(wateringMode==='sim')return;const wasActive=wateringMode==='hardware';clearTimeout(wateringFallback);wateringMode=null;pourUntil=0;if(wasActive)setWateringUi(false);if(confirmed){state.volume+=35;syncReservoir();appendLog('[Pump] Watering complete; 35 mL recorded from device event.');}else if(wasActive)appendLog('[Pump] Watering display stopped after 7 s safety timeout; no dispense amount recorded.');}
  function startSimulatedWatering(durationMs=7000){if(!telemetryActive||serialWriter||wateringActive)return;if(state.moisture!==null&&state.moisture>780){appendLog('[Sim] Over-watering lockout active (>780 ADC); watering blocked.');return;}if(state.volume+35>INITIAL_RESERVOIR_ML){appendLog('[Sim] Not enough reservoir for a 35 mL watering cycle.');return;}wateringMode='sim';setWateringUi(true);const startMoisture=state.moisture??495,startVolume=state.volume,targetMoisture=Math.min(895,startMoisture+165),duration=clamp(durationMs,1200,12000);pourUntil=performance.now()+duration;appendLog('[Sim] Watering cycle started.');let elapsed=0,lastChart=0;clearInterval(wateringRamp);wateringRamp=setInterval(()=>{elapsed=Math.min(duration,elapsed+100);const progress=elapsed/duration,ease=1-Math.pow(1-progress,2);state.moisture=Math.round(startMoisture+(targetMoisture-startMoisture)*ease);state.volume=Math.round(startVolume+35*progress);baseMoisture=state.moisture;updateRing(state.moisture);setWaterLevel(state.moisture,120);syncReservoir();updateLiveSafety();if(elapsed-lastChart>=1500){lastChart=elapsed;addTelemetryPoint(state.moisture,leafHealth);}if(elapsed>=duration){clearInterval(wateringRamp);wateringMode=null;pourUntil=0;setWateringUi(false);appendLog('[Sim] Dispensed 35 mL.');}},100);}
  function triggerWaterAnimation(durationMs=7000,fromDevice=false){if(wateringActive)return false;if(state.volume+35>INITIAL_RESERVOIR_ML){appendLog('[Pump] Not enough reservoir for a 35 mL watering cycle.');return false;}if(serialWriter){if(!fromDevice)sendSerial('WATER_NOW');startHardwareWatering();return true;}if(telemetryActive){startSimulatedWatering(durationMs);return true;}appendLog('[Pump] Connect a micro:bit via USB Serial (or toggle Simulate: ON) to run the pump.');return false;}

  /**
   * External integration API for hardware, camera, and AI extensions.
   * updateSensors({moisture, temp, light, threshold, autoMode}) updates readouts,
   * the dual-axis chart, LED moisture gauge and tank. triggerWaterAnimation(ms)
   * plays the watering cycle. updateVision({vitality, canopyPct, soilWetness})
   * writes vision metrics and reveals the camera/canvas slots. setGrowLight(bool)
   * switches the ring to blue output. log(text) appends a timestamped log row.
   * onControlAction(fn) receives {type, value, state} and returns an unsubscribe fn.
   */
  window.PlantBridge = {
    updateSensors({ moisture, temp, light, threshold, autoMode } = {}) {
      if (hasNumber(moisture)) {
        state.moisture = clamp(moisture, 0, 1023);
        baseMoisture=state.moisture;
        updateRing(state.moisture);
        setWaterLevel(state.moisture);
        updateLiveSafety();maybeAddTelemetryPoint(wateringActive?1500:4000);
      }
      if (hasNumber(temp)) { state.temp = Number(temp); $('stat-temp').innerHTML = `${state.temp.toFixed(1)} <small>°C</small>`; }
      if (hasNumber(light)) { state.light = Number(light); $('stat-light').innerHTML = `${Math.round(state.light)} <small>lx</small>`; }
      if (hasNumber(threshold)) { state.threshold = clamp(threshold, 150, 850); $('slider-threshold').value = String(state.threshold); $('label-threshold').textContent = String(state.threshold); }
      if (autoMode !== undefined) {
        state.autoMode = typeof autoMode==='boolean'?autoMode:/^(1|true|auto)$/i.test(String(autoMode));
        $('mode-label').textContent = state.autoMode ? 'AUTO' : 'MANUAL';
        $('btn-toggle-mode').setAttribute('aria-pressed', String(state.autoMode));
      }
    },
    triggerWaterAnimation,
    updateVision({ vitality, canopyPct, soilWetness } = {}) {
      if(!cameraStream||webcamVideo.readyState<2){appendLog('[Vision] Ignored external metrics because no live camera frame is available.');return;}
      if (hasNumber(vitality)) { leafHealth=Number(vitality);$('stat-vitality').innerHTML = `${leafHealth.toFixed(1)}<small>%</small>`;maybeAddTelemetryPoint(wateringActive?1500:4000); }
      if (hasNumber(canopyPct)) $('stat-canopy').innerHTML = `${Number(canopyPct).toFixed(1)}<small>%</small>`;
      if (hasNumber(soilWetness)) {topsoilWetness=Number(soilWetness);$('stat-soil-cv').innerHTML=`${topsoilWetness.toFixed(1)}<small>%</small>`;}
      $('live-cam-placeholder').classList.add('is-hidden');
      $('cv-placeholder').classList.add('is-hidden');
      $('webcam-video').classList.remove('hidden');
      appendLog('[Vision] Vision values received; placeholder overlays hidden.');
    },
    setGrowLight(isOn) {
      state.growLight = Boolean(isOn);
      ring.classList.toggle('is-growlight', state.growLight);
      $('grow-label').textContent = state.growLight ? 'ON' : 'OFF';
      $('btn-toggle-grow').setAttribute('aria-pressed', String(state.growLight));
    },
    log: appendLog,
    onControlAction(callback) {
      if (typeof callback !== 'function') throw new TypeError('PlantBridge.onControlAction expects a function.');
      callbacks.add(callback);
      return () => callbacks.delete(callback);
    }
    };

  $('btn-water-plant').addEventListener('click', () => {
    if(triggerWaterAnimation(7000))notifyAction('water', true);
  });
  document.querySelectorAll('.preset-pill').forEach(pill=>pill.addEventListener('click',()=>{
    const profile=HOBBY_PROFILES[pill.dataset.profile];if(!profile)return;activeProfile=profile;
    document.querySelectorAll('.preset-pill').forEach(option=>option.setAttribute('aria-pressed',String(option===pill)));
    if(activeProfile.isCustom){
      $('profile-tag').textContent='CUSTOM CARE PROFILE';
      $('profile-care-note').textContent=activeProfile.careNote;
      $('profile-target').textContent=`CUSTOM · ${state.threshold} ADC`;
      appendLog(`[Control] Custom plant profile selected (threshold ${state.threshold} ADC).`);
      return;
    }
    $('profile-tag').textContent=`${activeProfile.label.toUpperCase()} CARE NOTE`;
    $('profile-care-note').textContent=activeProfile.careNote;
    $('profile-target').textContent=`TARGET · ${activeProfile.threshold} ADC`;
    state.threshold=activeProfile.threshold;$('slider-threshold').value=String(state.threshold);$('label-threshold').textContent=String(state.threshold);updateLiveSafety();
    dispatchControl(`THRESH:${state.threshold}`,`Profile ${activeProfile.label} selected; threshold set to ${state.threshold}.`);
    notifyAction('threshold',state.threshold);
  }));
  $('btn-toggle-mode').addEventListener('click', () => {
    state.autoMode = !state.autoMode;
    $('mode-label').textContent = state.autoMode ? 'AUTO' : 'MANUAL';
    $('btn-toggle-mode').setAttribute('aria-pressed', String(state.autoMode));
    dispatchControl(`MODE:${state.autoMode?'AUTO':'MANUAL'}`,`Operating mode set to ${state.autoMode?'AUTO':'MANUAL'}.`);
    notifyAction('mode', state.autoMode ? 'AUTO' : 'MANUAL');
  });
  $('btn-sim-mode').addEventListener('click',()=>setTelemetryActive(!telemetryActive));
  requestAnimationFrame(drawWater);
  $('btn-toggle-grow').addEventListener('click', () => {
    window.PlantBridge.setGrowLight(!state.growLight);
    dispatchControl(`GROW:${state.growLight?'ON':'OFF'}`,`Grow light ${state.growLight?'on':'off'}.`);
    notifyAction('growLight', state.growLight);
  });
  $('slider-threshold').addEventListener('input', (event) => {
    state.threshold = Number(event.currentTarget.value);
    $('label-threshold').textContent = String(state.threshold);
    if(activeProfile.isCustom)$('profile-target').textContent=`CUSTOM · ${state.threshold} ADC`;
    updateLiveSafety();
    // The existing animation loop reads state.threshold each frame.
    notifyAction('threshold', state.threshold);
  });
  $('slider-threshold').addEventListener('change', () => {
    dispatchControl(`THRESH:${state.threshold}`,`Dryness threshold set to ${state.threshold}.`);
  });
  $('btn-start-cam').addEventListener('click', async () => {
    const camButton=$('btn-start-cam');
    if(cameraStream){cameraStream.getTracks().forEach(track=>track.stop());cameraStream=null;webcamVideo.pause();webcamVideo.srcObject=null;webcamVideo.classList.add('hidden');$('cam-badge').classList.add('is-hidden');$('cam-clock').classList.add('is-hidden');$('live-cam-placeholder').classList.remove('is-hidden');$('cv-placeholder').classList.remove('is-hidden');visionCtx.clearRect(0,0,visionCanvas.width,visionCanvas.height);leafHealth=null;canopyCoverage=null;topsoilWetness=null;$('stat-vitality').innerHTML='--<small>%</small>';$('stat-canopy').innerHTML='--<small>%</small>';$('stat-soil-cv').innerHTML='--<small>%</small>';camButton.textContent='Start Camera';appendLog('[Camera] Camera stopped.');return;}
    try{if(!navigator.mediaDevices?.getUserMedia)throw new Error('Webcam access is unavailable in this browser.');cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment',width:{ideal:1280},height:{ideal:720}}});webcamVideo.srcObject=cameraStream;webcamVideo.classList.remove('hidden');$('cam-badge').classList.remove('is-hidden');$('cam-clock').classList.remove('is-hidden');$('live-cam-placeholder').classList.add('is-hidden');$('cv-placeholder').classList.add('is-hidden');await webcamVideo.play();camButton.textContent='Turn Camera Off';updateClock();appendLog('[Camera] USB camera feed active.');}
    catch(error){if(cameraStream)cameraStream.getTracks().forEach(track=>track.stop());cameraStream=null;webcamVideo.srcObject=null;webcamVideo.classList.add('hidden');$('cam-badge').classList.add('is-hidden');$('cam-clock').classList.add('is-hidden');$('live-cam-placeholder').classList.remove('is-hidden');$('cv-placeholder').classList.remove('is-hidden');camButton.textContent='Start Camera';appendLog(`[Camera] Unable to start webcam: ${error.message}`);}
  });
  $('btn-connect-serial').addEventListener('click',()=>{if(serialWriter)disconnectSerial();else connectSerial();});
  $('btn-export-csv').addEventListener('click',()=>{if(!telemetryHistory.length){appendLog('[Export] No telemetry recorded yet.');return;}const number=value=>value==null?'':Number(value).toFixed(1);const rows=['timestamp,source,moisture,leaf_health,temperature,light',...telemetryHistory.map(r=>[r.timestamp,r.source||'',r.moisture??'',number(r.health),number(r.temp),r.light==null?'':Math.round(Number(r.light))].join(','))];const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([rows.join('\n')],{type:'text/csv'}));a.download='sylvaos-telemetry.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);});
  $('btn-save-snapshot').addEventListener('click',()=>{
    if(!cameraStream||webcamVideo.readyState<2){appendLog('[Journal] Start Camera first to capture a real snapshot.');return;}
    let img;try{if(!drawCover(analysisCtx,webcamVideo,320,180))throw new Error('No active camera frame');img=analysisCanvas.toDataURL('image/jpeg',.8);}catch(error){appendLog(`[Journal] Unable to capture camera frame: ${error.message}`);return;}
    const now=new Date(),time=`Today · ${new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',hour12:false}).format(now)}`;
    journalEntries=[{img,time,profile:activeProfile.label,health:leafHealth===null?'--':`${leafHealth.toFixed(1)}%`,moisture:state.moisture===null?'--':String(Math.round(state.moisture))},...journalEntries].slice(0,4);totalJournalCount+=1;renderJournal();
    const button=$('btn-save-snapshot');button.textContent='Saved ✓';button.classList.add('is-saved');clearTimeout(snapshotResetTimer);snapshotResetTimer=setTimeout(()=>{button.textContent='Save Snapshot';button.classList.remove('is-saved');},1200);
    appendLog(`[Journal] Saved ${activeProfile.label} snapshot (${leafHealth===null?'--':`${leafHealth.toFixed(1)}%`} health · ${state.moisture===null?'--':Math.round(state.moisture)} moisture).`);
  });
  $('btn-analyze-ai').addEventListener('click', analyzePlant);

  makeRing();
  setWaterLevel(state.moisture, 0);
  $('stat-temp').innerHTML='-- <small>°C</small>';$('stat-light').innerHTML='-- <small>lx</small>';syncReservoir();updateLiveSafety();
  createChart();
  updateClock();setInterval(updateClock,1000);requestAnimationFrame(visionFrame);
  initThemePicker();
  renderJournal();
  $('btn-start-cam').textContent='Start Camera';$('btn-connect-serial').textContent='Connect micro:bit';$('btn-sim-mode').hidden=false;$('btn-sim-mode').textContent='Simulate: OFF';$('hw-status-pill').innerHTML='<i></i> USB SERIAL: STANDBY';document.querySelector('.chart-status').innerHTML='<i></i> STANDBY';
  updateRing(null);setWaterLevel(null,0);updateTelemetryStatus();
})();
