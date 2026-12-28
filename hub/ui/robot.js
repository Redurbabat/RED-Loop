// Der Roboter: ein kleiner Raymarching-Shader ohne Bibliothek. Dreht sich mit der Maus und zeigt den Zustand.
const FRAG = `precision highp float;
uniform vec2 R,L;uniform float T,Y,W,E;uniform vec3 C;uniform float N;
mat2 r(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float box(vec3 p,vec3 b,float q){vec3 d=abs(p)-b+q;return length(max(d,0.))+min(max(d.x,max(d.y,d.z)),0.)-q;}
float cap(vec3 p,vec3 a,vec3 b,float q,float w){vec3 d=p-a,e=b-a;float h=clamp(dot(d,e)/dot(e,e),0.,1.);return length(d-e*h)-mix(q,w,h);}
float ell(vec3 p,vec3 r){float k=length(p/r);return k*(k-1.)/length(p/(r*r));}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
vec3 body(vec3 p){p.y-=.012*sin(T*1.3);p.xz*=r(Y);return p;}
vec3 head(vec3 p){p.y-=.97;p.xz*=r(L.x*.75);p.yz*=r(L.y*.35+N*.16+W*.03*sin(T*2.));return p/1.13;}
vec2 u(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 map(vec3 q){vec3 p=body(q),h=head(p),a=vec3(abs(p.x),p.yz);float s=sign(p.x);
 float hd=smin(ell(h-vec3(0.,.07,-.01),vec3(.235,.27,.255)),ell(h-vec3(0.,-.13,.045),vec3(.165,.2,.175)),.16);
 hd+=.006*smoothstep(.012,.0,abs(h.z-.02-.1*h.y))*step(-.3,h.y);
 hd*=1.13;vec2 d=vec2(hd,1.);
 float nk=length(p.xz)-(.075+.007*sin(p.y*95.));d=u(d,vec2(max(nk,abs(p.y-.6)-.13)*.8,1.));
 d=u(d,vec2(box(p-vec3(0.,.5,0.),vec3(.13,.035,.11),.03),1.));
 float y=clamp((p.y+.46)/.9,0.,1.),w=mix(.235,.47,smoothstep(0.,.85,y)),dz=mix(.15,.215,smoothstep(0.,.75,y));
 vec3 t=vec3(p.x*.4/w,p.y,p.z*.2/dz);float to=box(t-vec3(0.,.0,0.),vec3(.4,.47,.2),.17)*.72;
 to+=.012*smoothstep(.02,0.,abs(p.x))*smoothstep(.1,.3,p.z)*smoothstep(-.35,-.1,p.y);d=u(d,vec2(to,2.));
 float up=E*step(0.,p.x),sw=W*.035*sin(T*2.6+s*1.57);
 vec3 el=mix(vec3(.75,-.07,.02+sw),vec3(.86,.2,.08),up),ha=mix(vec3(.83,-.5,.13+sw*2.),vec3(.79+.07*sin(T*4.5),.7,.2),up);
 d=u(d,vec2(length(a-vec3(.535,.3,0.))-.105,1.));
 d=u(d,vec2(cap(a,vec3(.6,.27,0.),el,.095,.068),2.));d=u(d,vec2(length(a-el)-.062,1.));d=u(d,vec2(cap(a,el,ha,.07,.05),2.));
 vec3 hv=normalize(ha-el);d=u(d,vec2(smin(cap(a,ha+hv*.05,ha+hv*.13,.045,.05),cap(a,ha+hv*.14,ha+hv*.26,.034,.02),.04),1.));
 float wa=length(p.xz)-(.13+.009*sin(p.y*70.));d=u(d,vec2(max(wa,abs(p.y+.53)-.1)*.8,1.));
 d=u(d,vec2(box(p-vec3(0.,-.7,0.),vec3(.25,.09,.14),.07),1.));
 d=u(d,vec2(length(a-vec3(.25,-.8,0.))-.12,1.));d=u(d,vec2(cap(a,vec3(.25,-.86,0.),vec3(.27,-1.6,0.),.115,.09),2.));
 d=u(d,vec2(cap(a,vec3(.13,-.62,.12),vec3(.21,-.95,.12),.028,.028),1.));
 return d;}
vec3 nor(vec3 p){vec2 e=vec2(.0012,0.);return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x));}
float strip(vec3 d,vec3 c,float w,float h){d=normalize(d);float az=atan(d.x,d.z)-atan(c.x,c.z);az=abs(mod(az+3.14159,6.28318)-3.14159);return smoothstep(w,w*.45,az)*smoothstep(h,h*.5,abs(d.y-c.y));}
vec3 env(vec3 d){vec3 warm=vec3(1.,.87,.64);
 return vec3(.022,.021,.028)+warm*(1.5*strip(d,vec3(-.9,.25,.55),.34,.75)+1.15*strip(d,vec3(.95,.3,.25),.26,.8)+.75*smoothstep(.6,.95,d.y)+.2*smoothstep(-.15,-.6,d.y))+C*.16*smoothstep(-.3,-.9,d.y)*(.7+.3*sin(T*2.));}
void main(){vec2 v=(gl_FragCoord.xy*2.-R)/min(R.y,R.x*1.12);vec3 o=vec3(0.,.02,6.2),d=normalize(vec3(v.x*1.28,v.y*1.32+.02,-5.6));
 float t=4.8,m=0.;for(int i=0;i<72;i++){vec2 h=map(o+d*t);if(h.x<.0012){m=h.y;break;}t+=h.x*.88;if(t>7.6)break;}
 if(m<.5){gl_FragColor=vec4(0.);return;}
 vec3 p=o+d*t,n=nor(p),b=body(p);
 if(m>1.5){vec2 g=vec2(b.x+b.z*.6,b.y)*78.;float row=floor(g.y);g.x+=mod(row,2.)*.5;vec2 f=fract(g)-.5;n=normalize(n+vec3(f*.16*smoothstep(.5,.2,length(f)),0.));}
 vec3 e=reflect(d,n);float f=pow(1.-max(dot(n,-d),0.),4.),ao=clamp(map(p+n*.1).x/.1,.25,1.);
 vec3 warm=vec3(1.,.86,.62),c;
 if(m<1.5)c=env(e)*(.78+.5*f)+vec3(.02);
 else{float k=pow(max(dot(n,normalize(vec3(-.85,.55,.5))),0.),2.2),q=pow(max(dot(n,normalize(vec3(.95,.45,.1))),0.),2.6);c=vec3(.012,.012,.017)+warm*(k*k*.42+q*q*.5)+env(e)*.05+f*warm*.4*smoothstep(-.7,.5,n.y+abs(n.x)*.4);}
 c*=ao;
 vec3 h=head(b);if(m<1.5&&h.z>.08&&h.y>-.32&&h.y<.4&&abs(h.x)<.25&&b.y>.6){
  float bl=step(.13,mod(T+1.,5.2)),lid=mix(1.,.34,N);vec2 q=vec2(abs(h.x)-.093,h.y-.015);vec2 cell=q/.0165,id=floor(cell)+.5,fr=cell-id;
  float in_=step(length(id*vec2(.36,.52/lid)),1.35),on=(.8+.2*sin(T*4.+id.x*1.7+id.y*2.3))*mix(.18,1.,bl);
  c=mix(c,c*.5,smoothstep(.09,.05,length(q*vec2(1.,1.3))));c+=mix(C,vec3(1.,.95,.85),.45)*(in_*smoothstep(.42,.26,length(fr))*on*1.5)+C*.2*on*exp(-length(q)*22.);}
 c=c/(c+.62)*1.42;float fade=smoothstep(-.98,-.72,p.y);
 gl_FragColor=vec4(pow(clamp(c,0.,1.),vec3(.8))*fade,fade);}`;

const TAU = Math.PI * 2;
/** Das Übersetzen des Roboters kann ohne Grafikkarte sehr lange dauern. Darum steht die Seite zuerst, und gefragt wird erst, wenn er fertig ist. */
export function createRobot(box) {
  let real = null, state, on = false; const late = setTimeout(() => { if (!real) box.classList.add('flat'); }, 1500);
  const begin = () => makeRobot(box, made => { real = made; clearTimeout(late); if (state !== undefined) real.set(state); real.show(on); });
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
    at = Object.fromEntries([...'RLTYWECN'].map(n => [n, gl.getUniformLocation(program, n)]));
    return '';
  };
  const still = matchMedia('(prefers-reduced-motion:reduce)');
  let act = null; const goal = {x: 0, y: 0, yaw: -.12, work: 0, wave: 0, tired: 0}, now = {...goal};
  let lost = false, quality = 2, slow = 0, drag = null, visible = false, last = 0, clock = 1, frame = 0, color = [.95, .3, .4];
  const colors = {laeuft: [.95, .25, .38], freigabe: [.98, .45, .52], limit: [.95, .65, .25], pausiert: [.95, .65, .25], fehler: [1, .2, .2], frei: [1, .82, .55]};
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
    gl.viewport(0, 0, w, h); gl.uniform2f(at.R, w, h); gl.uniform2f(at.L, now.x, now.y); gl.uniform1f(at.T, clock); gl.uniform1f(at.Y, now.yaw); gl.uniform1f(at.W, now.work); gl.uniform1f(at.E, now.wave); gl.uniform1f(at.N, now.tired); gl.uniform3fv(at.C, color); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const wake = () => { if (!frame && visible) { last = performance.now() - 40; slow = 33; frame = requestAnimationFrame(draw); } };
  addEventListener('pointermove', e => { if (still.matches && !drag) return; const b = canvas.getBoundingClientRect(); if (!b.width) return;
    if (drag) goal.yaw = drag.yaw + (e.clientX - drag.x) / 130; goal.x = Math.max(-1, Math.min(1, (e.clientX - b.x - b.width / 2) / 500)); goal.y = Math.max(-1, Math.min(1, -(e.clientY - b.y - b.height * .25) / 600)); if (drag) wake(); });
  box.addEventListener('pointerdown', e => { drag = {x: e.clientX, yaw: goal.yaw}; box.setPointerCapture(e.pointerId); });
  for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, () => { drag = null; });
  document.addEventListener('visibilitychange', wake); new ResizeObserver(wake).observe(canvas); still.addEventListener('change', wake);
  // Nach dem Ruhezustand oder bei wenig Speicher nimmt der Browser die Fläche weg. Kommt sie wieder, kommt auch der Roboter wieder.
  canvas.addEventListener('webglcontextlost', e => { if (++losses < 4) e.preventDefault(); lost = true; flat('Kontext verloren'); });
  canvas.addEventListener('webglcontextrestored', () => { build(why => { if (why) return flat(why); lost = false; delete box.dataset.why; box.classList.remove('flat'); canvas.hidden = false; wake(); }); });
  /** Kurze Gesten. Wer weniger Bewegung wünscht, sieht keine. */
  const fade = t => Math.sin(Math.PI * Math.min(1, t)), GESTURES = {winken: [2.6, t => ({wave: t < .8 ? 1 : 0, yaw: .1 * fade(t)})], nicken: [1.5, t => ({y: -.9 * Math.abs(Math.sin(t * TAU)) * fade(t)})], schuetteln: [1.6, t => ({x: 1.1 * Math.sin(t * TAU * 2.5) * fade(t)})], jubeln: [2.4, t => ({wave: t < .85 ? 1 : 0, yaw: TAU * (t < 1 ? t * t * (3 - 2 * t) : 0), y: .5 * fade(t)})]};
  const gesture = name => { if (still.matches || !GESTURES[name] || act) return; const [long, fn] = GESTURES[name]; act = {at: clock, long, fn}; wake(); }; let pressed = null, turn = 0;
  box.addEventListener('pointerdown', e => { pressed = {x: e.clientX, y: e.clientY}; }); box.addEventListener('pointerup', e => { if (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 5) gesture(['winken', 'nicken', 'jubeln'][turn++ % 3]); pressed = null; });
  const robot = {gesture, set(state) { color = colors[state] ?? colors.frei; Object.assign(goal, {work: state === 'laeuft' ? 1 : 0, wave: state === 'freigabe' ? 1 : 0, tired: ['limit', 'pausiert'].includes(state) ? 1 : 0}); wake(); }, show(on) { visible = on; wake(); }};
  build(why => { if (why) return done(flat(why)); lost = false; box.classList.remove('flat'); done(robot); });
}
