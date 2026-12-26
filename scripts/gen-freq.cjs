const fs=require('fs');
const notes=['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const noteBenefits={C:'grounding and stability','C#':'focus and clarity','D':'creativity and flow','D#':'courage and momentum','E':'balance and vitality','F':'calm and healing','F#':'intuition and release','G':'expression and openness','G#':'reflection and insight','A':'awareness and alignment','A#':'energy and transformation','B':'rest and completion'};
const list=[];
const solfeggio=[
  [174,'Solfeggio 174 Hz','commonly associated with grounding and comfort'],
  [285,'Solfeggio 285 Hz','commonly associated with restoration and renewal'],
  [396,'Solfeggio 396 Hz','commonly associated with releasing fear and tension'],
  [417,'Solfeggio 417 Hz','commonly associated with change and clearing'],
  [432,'Natural Tuning 432 Hz','commonly associated with calm and natural harmony'],
  [528,'Solfeggio 528 Hz','commonly associated with transformation and positivity'],
  [639,'Solfeggio 639 Hz','commonly associated with connection and relationships'],
  [741,'Solfeggio 741 Hz','commonly associated with intuition and expression'],
  [852,'Solfeggio 852 Hz','commonly associated with awareness and clarity'],
  [963,'Solfeggio 963 Hz','commonly associated with unity and stillness'],
  [40,'Gamma Pulse 40 Hz','commonly associated with focus and cognitive engagement'],
  [110,'Sacred 110 Hz','commonly associated with meditation and grounding'],
  [111,'Cellular 111 Hz','commonly associated with calm and centering'],
  [222,'Alignment 222 Hz','commonly associated with balance and clarity'],
  [333,'Harmony 333 Hz','commonly associated with creativity and ease'],
  [444,'Clarity 444 Hz','commonly associated with presence and stability'],
  [555,'Change 555 Hz','commonly associated with transition and momentum'],
  [666,'Balance 666 Hz','commonly associated with reflection and grounding'],
  [777,'Insight 777 Hz','commonly associated with introspection and calm'],
  [888,'Abundance 888 Hz','commonly associated with confidence and flow'],
  [999,'Completion 999 Hz','commonly associated with closure and renewal'],
];
solfeggio.forEach(([hz,label,benefit])=>list.push({hz,label,benefit,category:'Solfeggio/Sacred'}));
for(let hz=1;hz<=4;hz++) list.push({hz,label:`Delta ${hz} Hz`,benefit:'commonly associated with deep rest and sleep',category:'Brainwave'});
for(let hz=5;hz<=8;hz++) list.push({hz,label:`Theta ${hz} Hz`,benefit:'commonly associated with meditation and creativity',category:'Brainwave'});
for(let hz=9;hz<=13;hz++) list.push({hz,label:`Alpha ${hz} Hz`,benefit:'commonly associated with relaxed focus and calm',category:'Brainwave'});
for(let hz=14;hz<=30;hz++) list.push({hz,label:`Beta ${hz} Hz`,benefit:'commonly associated with alertness and active thinking',category:'Brainwave'});
for(let hz=31;hz<=50;hz+=2) list.push({hz,label:`Gamma ${hz} Hz`,benefit:'commonly associated with high-focus and cognitive processing',category:'Brainwave'});
const chakra=[[256,'Root Chakra C','commonly associated with grounding and safety','Chakra'],[288,'Sacral Chakra D','commonly associated with creativity and flow','Chakra'],[320,'Solar Plexus E','commonly associated with confidence and energy','Chakra'],[341.3,'Heart Chakra F','commonly associated with compassion and balance','Chakra'],[384,'Throat Chakra G','commonly associated with communication and expression','Chakra'],[426.7,'Third Eye A','commonly associated with intuition and insight','Chakra'],[480,'Crown Chakra B','commonly associated with awareness and clarity','Chakra']];
chakra.forEach(([hz,label,benefit,category])=>list.push({hz,label,benefit,category}));
for(let oct=0;oct<=8;oct++){
  for(let i=0;i<12;i++){
    const midi = 12*(oct+1)+i;
    const hz = +(440*Math.pow(2,(midi-69)/12)).toFixed(2);
    if (hz>20000) continue;
    const n = notes[i];
    list.push({hz,label:`${n}${oct} (${hz} Hz)`,benefit:`commonly associated with ${noteBenefits[n]}`,category:'Musical Note'});
  }
}
for(let hz=50;hz<=1000;hz+=10){
  if (!list.some(x=>Math.abs(x.hz-hz)<0.5)) list.push({hz,label:`Tone ${hz} Hz`,benefit:'commonly associated with ambient focus and tonal balance',category:'Ambient Tone'});
}
const seen=new Set(); const uniq=[];
for(const item of list){ const k=item.label+'|'+item.hz; if(seen.has(k)) continue; seen.add(k); uniq.push(item); }
let extra=1;
while(uniq.length<300){ const hz=+(1000+extra*3.14).toFixed(2); uniq.push({hz,label:`Harmonic ${hz} Hz`,benefit:'commonly associated with resonance and ambient balance',category:'Harmonic'}); extra++; }
const out = 'export const FREQUENCIES = ' + JSON.stringify(uniq, null, 2) + ';\n\nexport const FREQUENCY_CATEGORIES = [...new Set(FREQUENCIES.map(f=>f.category))];\n';
fs.mkdirSync('src/utils',{recursive:true});
fs.writeFileSync('src/utils/frequencies.js', out);
console.log(uniq.length);
