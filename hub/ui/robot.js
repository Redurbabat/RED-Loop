// Der Roboter: ein kleiner Raymarching-Shader ohne Bibliothek. Weisse Hülle, Glasvisier, Augen mit Mimik. Er schaut der Maus nach und zeigt den Zustand.
const FRAG = `precision highp float;
uniform vec2 R,L;uniform float T,Y,W,E,N,S;uniform vec3 C;
mat2 r(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float box(vec3 p,vec3 b,float q){vec3 d=abs(p)-b+q;return length(max(d,0.))+min(max(d.x,max(d.y,d.z)),0.)-q;}
float flat2(vec2 p,vec2 b,float q){vec2 d=abs(p)-b+q;return length(max(d,0.))+min(max(d.x,d.y),0.)-q;}
float cap(vec3 p,vec3 a,vec3 b,float q,float w){vec3 d=p-a,e=b-a;float h=clamp(dot(d,e)/dot(e,e),0.,1.);return length(d-e*h)-mix(q,w,h);}
float ell(vec3 p,vec3 r){float k=length(p/r);return k*(k-1.)/length(p/(r*r));}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float disc(vec3 p,float w,float t,float q){vec2 d=vec2(length(p.yz)-w,abs(p.x)-t)+q;return length(max(d,0.))+min(max(d.x,d.y),0.)-q;}
vec3 body(vec3 p){p.y-=.016*sin(T*1.3);p.xz*=r(Y);return p;}
vec3 head(vec3 p){p.y-=.5;p.xy*=r(.025*sin(T*.7)+.1*E);p.xz*=r(L.x*.6);p.yz*=r(L.y*.3+N*.17+W*.03*sin(T*2.));p.y-=.37;return p;}
float visor(vec3 h){return flat2(h.xy-vec2(0.,-.012),vec2(.345,.222),.185);}
vec2 u(vec2 a,vec2 b){return a.x<b.x?a:b;}
// 1 weisse Hülle, 2 dunkles Gelenk, 3 rot, 4 Licht
vec2 map(vec3 q){vec3 p=body(q),h=head(p),a=vec3(abs(p.x),p.yz),g=vec3(abs(h.x),h.yz);
 float hd=smin(box(h,vec3(.43,.335,.35),.29),ell(h-vec3(0.,.05,-.02),vec3(.43,.34,.37)),.08);
 if(h.z>0.){float v=visor(h);hd+=.016*smoothstep(.006,-.012,v);}
 vec2 d=vec2(hd*.92,1.);
 vec3 e=g-vec3(.435,-.01,-.01);d=u(d,vec2(disc(e,.135,.045,.03),3.));d=u(d,vec2(disc(e-vec3(.04,0.,0.),.092,.018,.012),1.));
 float ri=length(vec2(length(e.yz)-.062,e.x-.06))-.0085;d=u(d,vec2(ri,4.));
 float nk=length(p.xz)-(.105+.008*sin(p.y*110.));d=u(d,vec2(max(nk,abs(p.y-.47)-.12)*.7,2.));
 float to=smin(ell(p-vec3(0.,.12,0.),vec3(.395,.33,.29)),ell(p-vec3(0.,-.2,0.),vec3(.3,.42,.235)),.2);
 float co=length(vec2(length(p.xz)-.135,p.y-.425))-.03;d=u(d,vec2(co,3.));
 float ch=length(p.xy-vec2(0.,.2));if(p.z>0.)to+=.012*smoothstep(.1,.092,ch);
 to+=.007*smoothstep(.008,0.,abs(p.y+.1+.12*p.x*p.x))*step(.0,p.z);d=u(d,vec2(to*.85,1.));
 if(p.z>0.)d=u(d,vec2(length(vec2(ch-.064,p.z-.268))-.011,4.));
 float up=E*step(0.,p.x),s=sign(p.x),sw=W*.04*sin(T*2.6+s*1.57);
 vec3 el=mix(vec3(.62,-.17,.03+sw),vec3(.75,.13,.1),up),ha=mix(vec3(.62,-.52,.17+sw*2.),vec3(.8+.07*sin(T*4.5),.5,.2),up);
 d=u(d,vec2(length(a-vec3(.415,.2,0.))-.105,2.));
 d=u(d,vec2(smin(ell(a-vec3(.505,.2,0.),vec3(.125,.14,.135)),cap(a,vec3(.53,.14,0.),mix(vec3(.53,.14,0.),el,.72),.085,.07),.07)*.9,1.));
 d=u(d,vec2(length(a-el)-.066,2.));vec3 hv=normalize(ha-el),fw=el+hv*.09;
 d=u(d,vec2(cap(a,fw,ha,.075,.092),1.));d=u(d,vec2(cap(a,ha+hv*.07,ha+hv*.105,.074,.07),3.));
 vec3 sd=normalize(cross(hv,vec3(0.,0.,1.))),pm=ha+hv*.2;
 float hn=ell(a-pm,vec3(.085,.085,.062)),fx=dot(a-pm,sd);vec3 fa=a-sd*(fx-abs(fx));
 hn=smin(hn,min(cap(fa,pm+hv*.04,pm+hv*.15,.029,.025),cap(fa,pm+sd*.045+hv*.04,pm+sd*.07+hv*.13,.029,.025)),.025);
 hn=smin(hn,cap(a,pm+sd*.05,pm+sd*.125+hv*.045,.029,.025),.03);d=u(d,vec2(hn*.9,2.));
 d=u(d,vec2(ell(p-vec3(0.,-.6,0.),vec3(.2,.1,.16))*.9,2.));
 return d;}
// Schleifen statt vieler einzelner Aufrufe: So ist die Grafikkarte viel schneller bereit
vec3 nor(vec3 p){vec3 n=vec3(0.);for(int i=0;i<4;i++){float k=float(i);vec3 e=mod(floor(vec3((k+3.)*.5,k*.5,k)),2.)*2.-1.;n+=e*map(p+e*.0011).x;}return normalize(n);}
float soft(vec3 d,vec3 c,float w,float h){vec3 k=normalize(c),x=normalize(cross(vec3(0.,1.,0.),k)),y=cross(k,x);float z=dot(d,k);if(z<=0.)return 0.;vec2 q=vec2(dot(d,x),dot(d,y))/z;return smoothstep(.12,-.06,flat2(q,vec2(w,h),.1));}
// Ein Fotostudio: grosses Licht links oben, schmales rechts, heller Himmel, dunkler Boden
vec3 env(vec3 d){vec3 c=mix(vec3(.05,.05,.065),vec3(.30,.31,.35),smoothstep(-.35,.9,d.y));
 c+=vec3(1.,.97,.93)*1.9*soft(d,vec3(-.75,.75,.62),.42,.3);c+=vec3(.86,.92,1.)*1.1*soft(d,vec3(1.,.35,.35),.13,.6);
 return c+C*.22*smoothstep(-.1,-.9,d.y);}
float arc(vec2 e,float w,float q){return max(abs(length(e)-w)-q,-e.y);}
float eyes(vec2 q){vec2 k=q-vec2(L.x*.04+W*.018*sin(T*1.7),.012+L.y*.03-N*.02);vec2 e=vec2(abs(k.x)-.142,k.y);
 float bl=mod(T+1.,4.6),op=1.-.93*smoothstep(.0,.06,bl)*smoothstep(.17,.1,bl);
 float hy=mix(.074,.054,W)*op,d=flat2(e,vec2(.046,max(hy,.008)),min(.046,max(hy,.008)));
 d=max(d,mix(-1.,e.y+.004,N));d=max(d,mix(-1.,(e.y-.028+e.x*.75)*.8,S));
 return mix(d,arc(e+vec2(0.,.026),.055,.0145),smoothstep(.35,.65,E));}
void main(){vec2 v=(gl_FragCoord.xy*2.-R)/min(R.y,R.x*1.12);vec3 o=vec3(0.,.1,6.2),d=normalize(vec3(v.x*1.28,v.y*1.32-.06,-5.6));
 float px=2.6/min(R.y,R.x*1.12)/5.6,t=4.9,m=0.,al=1.,near=1e3,nt=0.,nm=0.;
 for(int i=0;i<80;i++){vec2 h=map(o+d*t);if(h.x<.0009){m=h.y;break;}float k=h.x/(t*px);if(k<near){near=k;nt=t;nm=h.y;}t+=h.x*.9;if(t>7.3)break;}
 if(m<.5){if(near>1.){gl_FragColor=vec4(0.);return;}m=nm;t=nt;al=1.-near;}
 vec3 p=o+d*t,n=nor(p),b=body(p),h=head(b),e=reflect(d,n),c;float nv=max(dot(n,-d),0.),f=pow(1.-nv,5.);
 vec3 key=normalize(vec3(-.6,.75,.75)),rim=normalize(vec3(.95,.25,-.35));
 float ao=1.,sh=1.,kd=max(dot(n,key),0.);
 for(int i=0;i<10;i++){float j=float(i),k=i<4?.031+.019*j*(j+2.):.07*(j-3.);float q=map(i<4?p+n*k:p+n*.01+key*k).x;if(i<4)ao-=max(k-q,0.)*1.15/(1.35+j*.35);else sh=min(sh,.5+.5*q/(.16*k));}
 ao=clamp(ao,.18,1.);sh=smoothstep(0.,1.,sh);
 vec3 dif=vec3(1.,.97,.93)*kd*mix(.28,1.,sh)*.92+mix(vec3(.13,.12,.14),vec3(.36,.38,.44),n.y*.5+.5)*ao+vec3(.75,.85,1.)*pow(max(dot(n,rim),0.),2.)*.45;
 float vi=visor(h),face=step(vi,-.004)*step(.12,h.z)*step(m,1.5)*step(.52,b.y),chest=step(length(b.xy-vec2(0.,.2)),.094)*step(.1,b.z)*step(m,1.5)*step(b.y,.32);
 if(m>3.5)c=mix(C,vec3(1.),.35)*1.7;
 else if(face>.5){vec3 g=vec3(.008,.009,.014);float q=eyes(h.xy),pu=.9+.1*sin(T*2.);
  vec3 li=mix(C,vec3(1.),.38);float scan=.86+.14*smoothstep(-.2,.6,sin(h.y*330.));
  float sm=arc(vec2(h.x-L.x*.04,-(h.y-L.y*.03+.09)),.042,.0065);
  float edge=2.*px*t;g+=li*1.75*smoothstep(edge,-edge,q)*scan*pu+C*(.24*exp(-max(q,0.)*34.)+.012)*pu;
  g+=li*1.1*smoothstep(edge,-edge,sm)*(1.-N)*(1.-S)*(1.-W);
  c=g+env(e)*(.045+.75*f)+vec3(.5,.55,.65)*.10*smoothstep(.02,.2,h.y+h.x*.35)*smoothstep(-.0,-.03,vi);}
 else if(chest>.5)c=vec3(.01,.011,.016)+env(e)*(.06+.6*f)+C*.22*exp(-abs(length(b.xy-vec2(0.,.2))-.064)*60.);
 else if(m<1.5){c=vec3(.86,.865,.88)*dif+env(e)*(.055+.55*f)*ao;c+=C*.10*exp(-max(length(b.xy-vec2(0.,.2))-.09,0.)*22.)*step(0.,b.z)*step(b.y,.4);}
 else if(m<2.5)c=vec3(.045,.047,.058)*dif+env(e)*(.13+.6*f)*ao;
 else c=vec3(.72,.035,.085)*dif+env(e)*(.07+.55*f)*ao;
 c=c*(1.+c*.12)/(1.+c*.42);c=pow(clamp(c,0.,1.),vec3(.4545*1.12));
 c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5)-.5)/255.;
 float a=al*smoothstep(-.74,-.4,p.y);gl_FragColor=vec4(clamp(c,0.,1.)*a,a);}`;

const TAU = Math.PI * 2;
/** Das Übersetzen des Roboters kann ohne Grafikkarte sehr lange dauern. Darum steht die Seite zuerst mit einem Standbild des Roboters, und das bewegte kommt, wenn es gezeichnet ist. */
export function createRobot(box) {
  let real = null, state, on = false; box.classList.add('flat');
  const begin = () => makeRobot(box, made => { real = made; if (state !== undefined) real.set(state); real.show(on); });
  requestAnimationFrame(() => setTimeout(begin, 50));
  return {set(s) { state = s; real?.set(s); }, show(v) { on = v; real?.show(v); }, gesture(name) { real?.gesture(name); }};
}
function makeRobot(box, done) {
  const canvas = box.querySelector('canvas'), gl = canvas.getContext('webgl', {alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power'});
  const flat = why => { box.dataset.why = why; box.classList.add('flat'); canvas.hidden = true; return {set() {}, show() {}, gesture() {}}; };
  if (!gl) return done(flat('kein WebGL'));
  const quietly = gl.getExtension('KHR_parallel_shader_compile');
  let at, losses = 0;
  /** Ruft `then` mit dem Grund auf, wenn es nicht geht, sonst mit einem leeren Text. */
  const build = then => {
    const program = gl.createProgram(), shaders = [];
    for (const [type, source] of [[gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(type); if (!s || !program) return then('Kontext verloren'); gl.shaderSource(s, source); gl.compileShader(s); gl.attachShader(program, s); shaders.push(s); }
    gl.bindAttribLocation(program, 0, 'a'); gl.linkProgram(program); const wait = () => { if (quietly && !gl.isContextLost() && !gl.getProgramParameter(program, quietly.COMPLETION_STATUS_KHR)) setTimeout(wait, 60); else then(finish(program, shaders)); }; wait();
  };
  const finish = (program, shaders) => {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return (gl.isContextLost() ? 'Kontext verloren' : `${gl.getProgramInfoLog(program)} ${shaders.map(s => gl.getShaderInfoLog(s) ?? '').join(' ')}`.trim().slice(0, 400));
    gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    at = Object.fromEntries([...'RLTYWECNS'].map(n => [n, gl.getUniformLocation(program, n)]));
    return '';
  };
  const still = matchMedia('(prefers-reduced-motion:reduce)');
  let act = null; const goal = {x: 0, y: 0, yaw: -.12, work: 0, wave: 0, tired: 0, sad: 0}, now = {...goal};
  let lost = false, quality = 2, slow = 0, drag = null, visible = false, last = 0, clock = 1, frame = 0, color = [.95, .3, .4];
  const colors = {laeuft: [.95, .25, .38], freigabe: [.98, .45, .52], limit: [.95, .65, .25], pausiert: [.95, .65, .25], fehler: [1, .2, .2], frei: [.3, .92, .8]};
  function draw(time) {
    frame = 0; if (!visible || lost || document.hidden) return;
    const quiet = still.matches;
    if (!quiet) frame = requestAnimationFrame(draw);
    if (!quiet && time - last < 31) return; // rund 30 Bilder pro Sekunde reichen
    if (!quiet) { slow = slow * .9 + (time - last) * .1; if (slow > 52 && quality > .7) { quality *= .78; slow = 33; } }
    const dt = Math.min((time - last) / 1000, .1); last = time; if (!quiet) clock += dt;
    const g = act && !quiet ? act.fn((clock - act.at) / act.long) : null; if (act && clock - act.at >= act.long) act = null; const aim = g ? {...goal, ...Object.fromEntries(Object.entries(g).map(([k, v]) => [k, k === 'wave' ? Math.max(goal.wave, v) : goal[k] + v]))} : goal;
    for (const k in goal) now[k] += (aim[k] - now[k]) * (quiet ? 1 : Math.min(1, dt * 6));
    const scale = Math.min(devicePixelRatio * 1.5, quality), w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
    if (!w || !h) return; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.uniform2f(at.R, w, h); gl.uniform2f(at.L, now.x, now.y); gl.uniform1f(at.T, clock); gl.uniform1f(at.Y, now.yaw); gl.uniform1f(at.W, now.work); gl.uniform1f(at.E, now.wave); gl.uniform1f(at.N, now.tired); gl.uniform1f(at.S, now.sad); gl.uniform3fv(at.C, color); gl.drawArrays(gl.TRIANGLES, 0, 3); box.classList.remove('flat');
  }
  const wake = () => { if (!frame && visible) { last = performance.now() - 40; slow = 33; frame = requestAnimationFrame(draw); } };
  addEventListener('pointermove', e => { if (still.matches && !drag) return; const b = canvas.getBoundingClientRect(); if (!b.width) return;
    if (drag) goal.yaw = drag.yaw + (e.clientX - drag.x) / 130; goal.x = Math.max(-1, Math.min(1, (e.clientX - b.x - b.width / 2) / 500)); goal.y = Math.max(-1, Math.min(1, -(e.clientY - b.y - b.height * .25) / 600)); if (drag) wake(); });
  box.addEventListener('pointerdown', e => { drag = {x: e.clientX, yaw: goal.yaw}; box.setPointerCapture(e.pointerId); });
  for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, () => { drag = null; });
  document.addEventListener('visibilitychange', wake); new ResizeObserver(wake).observe(canvas); still.addEventListener('change', wake);
  // Nach dem Ruhezustand oder bei wenig Speicher nimmt der Browser die Fläche weg. Kommt sie wieder, kommt auch der Roboter wieder.
  canvas.addEventListener('webglcontextlost', e => { if (++losses < 4) e.preventDefault(); lost = true; flat('Kontext verloren'); });
  canvas.addEventListener('webglcontextrestored', () => { build(why => { if (why) return flat(why); lost = false; delete box.dataset.why; canvas.hidden = false; wake(); }); });
  /** Kurze Gesten. Wer weniger Bewegung wünscht, sieht keine. */
  const fade = t => Math.sin(Math.PI * Math.min(1, t)), GESTURES = {winken: [2.6, t => ({wave: t < .8 ? 1 : 0, yaw: .1 * fade(t)})], nicken: [1.5, t => ({y: -.9 * Math.abs(Math.sin(t * TAU)) * fade(t)})], schuetteln: [1.6, t => ({x: 1.1 * Math.sin(t * TAU * 2.5) * fade(t)})], jubeln: [2.4, t => ({wave: t < .85 ? 1 : 0, yaw: TAU * (t < 1 ? t * t * (3 - 2 * t) : 0), y: .5 * fade(t)})]};
  const gesture = name => { if (still.matches || !GESTURES[name] || act) return; const [long, fn] = GESTURES[name]; act = {at: clock, long, fn}; wake(); }; let pressed = null, turn = 0;
  box.addEventListener('pointerdown', e => { pressed = {x: e.clientX, y: e.clientY}; }); box.addEventListener('pointerup', e => { if (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 5) gesture(['winken', 'nicken', 'jubeln'][turn++ % 3]); pressed = null; });
  const robot = {gesture, set(state) { color = colors[state] ?? colors.frei; Object.assign(goal, {work: state === 'laeuft' ? 1 : 0, wave: state === 'freigabe' ? 1 : 0, tired: ['limit', 'pausiert'].includes(state) ? 1 : 0, sad: state === 'fehler' ? 1 : 0}); wake(); }, show(on) { visible = on; wake(); }};
  build(why => { if (why) return done(flat(why)); lost = false; done(robot); });
}
