
// ------- Simple state -------
const state = {
  rideType: 'Endurance',
  rideTime: 10,            // minutes
  difficulty: 'Easy',
  isRunning: false,
  isPaused: false,
  totalSeconds: 0,
  remainingSeconds: 0,
  plan: [],
  planIndex: 0,
  hapticsEnabled: true,
  tickHandle: null,
};



// ------- Helpers -------
function difficultyScale(diff){
  if(diff === 'Easy') return 0.85;
  if(diff === 'Hard') return 1.25;
  return 1.0; // Medium/default
}

function haptic(kind='tick'){
  try{
    if (!state.hapticsEnabled) return;
    if (!('vibrate' in navigator)) return;
    if (kind==='tick'){
      navigator.vibrate(10);           // short tap each minute
    } else if (kind==='segment'){
      navigator.vibrate([20, 40, 20]); // stronger pattern on segment change
    } else if (kind==='finish'){
      navigator.vibrate([40, 60, 40, 60, 40]);
    }
  }catch(e){/* ignore */}
}

function $(sel){ return document.querySelector(sel); }
function $all(sel){ return Array.from(document.querySelectorAll(sel)); }

function secondsToMMSS(s){
  const m = Math.floor(s/60).toString().padStart(2,'0');
  const sec = (s%60).toString().padStart(2,'0');
  return `${m}:${sec}`;
}

function setSelection(containerId){
  const el = document.getElementById(containerId);
  el.addEventListener('click', (e)=>{
    const btn = e.target.closest('button');
    if(!btn) return;
    $all(`#${containerId} .chip`).forEach(b=>b.classList.remove('selected'));
    btn.classList.add('selected');
  });
}

// Build a simple segment plan based on type & difficulty
function buildPlan(type, minutes, difficulty){
  const total = minutes * 60;
  const segments = [];
  const diffMult = difficulty === 'Easy' ? 0.8 : (difficulty === 'Medium' ? 1.0 : 1.2);

  if(type === 'Endurance'){
    // 2-min warmup, steady, 1-min cooldown
    const warm = Math.min(120, Math.floor(total*0.15));
    const cool = Math.min(60, Math.floor(total*0.1));
    const steady = total - warm - cool;
    segments.push({ label:'Warmup', seconds:warm, cadence:[80,90], resistance: 20*diffMult });
    segments.push({ label:'Steady', seconds:steady, cadence:[85,95], resistance: 30*diffMult });
    segments.push({ label:'Cooldown', seconds:cool, cadence:[70,80], resistance: 15*diffMult });
  }else if(type === 'Intervals'){
    // 1-min on / 1-min off repeats after 2-min warmup
    const warm = Math.min(120, Math.floor(total*0.15));
    let remaining = total - warm;
    segments.push({ label:'Warmup', seconds:warm, cadence:[80,90], resistance: 18*diffMult });
    while(remaining > 0){
      const on = Math.min(60, remaining); remaining -= on;
      segments.push({ label:'Hard', seconds:on, cadence:[100,110], resistance: 45*diffMult });
      if(remaining <= 0) break;
      const off = Math.min(60, remaining); remaining -= off;
      segments.push({ label:'Easy', seconds:off, cadence:[75,85], resistance: 20*diffMult });
    }
  }else if(type === 'Climb'){
    // ramp up resistance every segment
    const segLen = 60; // 1-min segments
    const count = Math.max(1, Math.floor(total / segLen));
    for(let i=0;i<count;i++){
      const level = 25 + i* (35/count) * diffMult; // 25% -> ~60%
      segments.push({ label: `Climb ${i+1}`, seconds: segLen, cadence:[70,80], resistance: Math.round(level) });
    }
    const used = count*segLen;
    const extra = total - used;
    if(extra>0) segments.push({ label:'Peak', seconds: extra, cadence:[65,75], resistance: Math.round(65*diffMult) });
  }
  return segments;
}

function updateHUD(){
  $('#countdown').textContent = secondsToMMSS(state.remainingSeconds);
  $('#totalTimeSmall').textContent = secondsToMMSS(state.totalSeconds - state.remainingSeconds);
  const seg = state.plan[state.planIndex] || {};
  $('#segmentLabel').textContent = seg.label || '';
  if(seg.cadence){
    const cadStr = Array.isArray(seg.cadence) ? `${seg.cadence[0]}–${seg.cadence[1]}` : `${seg.cadence}`;
    $('#cadence').textContent = cadStr;
  }
  if(typeof seg.resistance !== 'undefined'){
    $('#resistance').textContent = Math.round(seg.resistance);
  }
}

function nextSegment(){
  state.planIndex++;
  haptic('segment');
  if(state.planIndex >= state.plan.length){
    finishRide();
  }
}

function tick(){
  if(!state.isRunning || state.isPaused) return;
  if(state.remainingSeconds > 0){
    state.remainingSeconds--;
    // Haptic: minute tick
    if(state.remainingSeconds % 60 === 0 && state.remainingSeconds > 0){ haptic('tick'); }
    // If current segment finished, advance
    const segRem = state.plan.slice(0, state.planIndex+1).reduce((s,seg)=>s+seg.seconds,0) - (state.totalSeconds - state.remainingSeconds);
    if(segRem <= 0){
      nextSegment();
    }
    updateHUD(); updateStoryProgress();
  }else{
    finishRide();
  }
}

function startRide(){
  // Read selections
  state.rideType = document.querySelector('#rideType .chip.selected').dataset.value;
  state.rideTime = parseInt(document.querySelector('#rideTime .chip.selected').dataset.value,10);
  state.difficulty = document.querySelector('#rideDifficulty .chip.selected').dataset.value;

  state.totalSeconds = state.rideTime*60;
  state.remainingSeconds = state.totalSeconds;
  state.plan = buildPlan(state.rideType, state.rideTime, state.difficulty);
  state.planIndex = 0;
  state.isRunning = true;
  state.isPaused = false;

  // Switch screens
  document.getElementById('setupScreen').classList.remove('active');
  const hud = document.getElementById('hudScreen');
  hud.style.display = 'block';

  updateHUD(); updateStoryProgress();
  if(state.tickHandle) clearInterval(state.tickHandle);
  state.tickHandle = setInterval(tick, 1000);

  // Keep screen awake if possible
  if ('wakeLock' in navigator && navigator.wakeLock.request) {
    navigator.wakeLock.request('screen').catch(()=>{});
  }
}

function pauseRide(){
  state.isPaused = !state.isPaused;
  $('#pauseBtn').textContent = state.isPaused ? 'Resume' : 'Pause';
}

function endRide(){
  state.remainingSeconds = 0;
  finishRide();
}

function finishRide(){
  state.isRunning = false;
  haptic('finish');
  if(state.tickHandle) clearInterval(state.tickHandle);
  // Show celebration
  document.getElementById('celebration').classList.remove('hidden');
}


let endCountdownTimer = null;

function bindEndConfirm(){
  const endBtn = document.getElementById('endBtn');
  const overlay = document.getElementById('endConfirm');
  const cancelBtn = document.getElementById('endCancel');
  const cdSpan = document.getElementById('endCountdown');

  function hideOverlay(){
    if (overlay){ overlay.classList.add('hidden'); overlay.setAttribute('aria-hidden','true'); }
  }

  if(endBtn && overlay && cancelBtn && cdSpan){
    endBtn.addEventListener('click', ()=>{
      // Pause and start countdown
      state.isPaused = true;
      const pb = document.getElementById('pauseBtn');
      if (pb) pb.textContent = 'Resume';
      let secs = 3;
      cdSpan.textContent = secs;
      overlay.classList.remove('hidden');
      overlay.setAttribute('aria-hidden','false');

      // Clear any previous timer
      if(endCountdownTimer) clearInterval(endCountdownTimer);
      endCountdownTimer = setInterval(()=>{
        secs -= 1;
        if (secs <= 0){
          clearInterval(endCountdownTimer);
          endCountdownTimer = null;
          hideOverlay();
          endRide(); // execute original end behavior
        } else {
          cdSpan.textContent = secs;
        }
      }, 1000);
    });

    cancelBtn.addEventListener('click', ()=>{
      if(endCountdownTimer){ clearInterval(endCountdownTimer); endCountdownTimer = null; }
      hideOverlay();
    });
  }
}


function bindStoryEditor(){
  const btn = document.getElementById('openEditorBtn');
  const modal = document.getElementById('storyEditorModal');
  const text = document.getElementById('storyEditorText');
  const save = document.getElementById('editorSave');
  const cancel = document.getElementById('editorCancel');
  const loadDef = document.getElementById('loadDefaultStory');
  const dl = document.getElementById('storyDownload');
  const err = document.getElementById('editorError');

  async function loadDefault(){
    try{
      const res = await fetch('assets/adventure.json');
      const data = await res.json();
      text.value = JSON.stringify(data, null, 2);
      err.style.display='none';
    }catch(e){
      text.value = '[]';
    }
  }

  function open(){
    modal.classList.remove('hidden'); modal.setAttribute('aria-hidden','false');
    // Prefill from localStorage or default
    try{
      const saved = localStorage.getItem('bikecoach_adventure_json');
      if(saved){ text.value = saved; } else { loadDefault(); }
    }catch(e){ loadDefault(); }
  }
  function close(){
    modal.classList.add('hidden'); modal.setAttribute('aria-hidden','true');
  }

  if(btn){
    btn.addEventListener('click', open);
  }
  if(cancel){
    cancel.addEventListener('click', close);
  }
  if(save){
    save.addEventListener('click', ()=>{
      try{
        const parsed = JSON.parse(text.value);
        if(!Array.isArray(parsed)) throw new Error('Root must be an array of events.');
        // Save to localStorage and live-apply if adventure mode is active
        localStorage.setItem('bikecoach_adventure_json', text.value);
        if(state && state.adventure){
          state.adventure.script = parsed;
        }
        err.style.display='none';
        close();
      }catch(e){
        err.textContent = 'Invalid JSON: ' + e.message;
        err.style.display='block';
      }
    });
  }
  if(loadDef){
    loadDef.addEventListener('click', loadDefault);
  }
  if(dl){
    dl.addEventListener('click', ()=>{
      const blob = new Blob([text.value], {type:'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = 'adventure.json';
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
    });
  }
}

function bindUI(){
  bindExitControls();
setSelection('rideType');
  setSelection('rideTime');
  setSelection('rideDifficulty');
  $('#startBtn').addEventListener('click', startRide);
  $('#pauseBtn').addEventListener('click', pauseRide);
  $('#endBtn').addEventListener('click', endRide);


  // Load persisted haptics preference
  try{
    const saved = localStorage.getItem('bikecoach_haptics');
    if(saved !== null){ state.hapticsEnabled = saved === 'true';   bindEndConfirm();
  bindStoryEditor();
}
  }catch(e){}
  const toggle = document.getElementById('hapticsToggle');
  if (toggle){
    toggle.checked = !!state.hapticsEnabled;
    toggle.addEventListener('change', ()=>{
      state.hapticsEnabled = toggle.checked;
      try{ localStorage.setItem('bikecoach_haptics', String(state.hapticsEnabled)); }catch(e){}
    });
  }

}

document.addEventListener('DOMContentLoaded', bindUI);

function bindExitControls(){
  $('#exitBtn').addEventListener('click', ()=>{
    state.isPaused = true;
    $('#pauseBtn').textContent = 'Resume';
    document.getElementById('exitConfirm').classList.remove('hidden');
  });
  $('#exitCancel').addEventListener('click', ()=>{
    document.getElementById('exitConfirm').classList.add('hidden');
  });
  $('#exitConfirmBtn').addEventListener('click', ()=>{
    state.isRunning = false;
    clearInterval(state.tickHandle);
    document.getElementById('hudScreen').style.display='none';
    document.getElementById('setupScreen').classList.add('active');
    document.getElementById('exitConfirm').classList.add('hidden');
  });
}
