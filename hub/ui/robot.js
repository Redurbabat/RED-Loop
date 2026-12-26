// Der Roboter: ein kleiner Raymarching-Shader ohne Bibliothek. Dreht sich mit der Maus und zeigt den Zustand.
const FRAG = `precision highp float;
uniform vec2 R,L;uniform float T,Y,W,E;uniform vec3 C;uniform float N;
mat2 r(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float box(vec3 p,vec3 b,float q){vec3 d=abs(p)-b+q;return length(max(d,0.))+min(max(d.x,max(d.y,d.z)),0.)-q;}
float cap(vec3 p,vec3 a,vec3 b,float q){vec3 d=p-a,e=b-a;return length(d-e*clamp(dot(d,e)/dot(e,e),0.,1.))-q;}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
vec3 body(vec3 p){p.y-=.035*sin(T*1.6);p.xz*=r(Y);return p;}
vec3 head(vec3 p){p.y-=.6+.012*sin(T*1.6+.8);p.xz*=r(L.x*.55);p.yz*=r(L.y*.4+W*.06*sin(T*2.4));return p;}
vec2 u(vec2 a,vec2 b){return a.x<b.x?a:b;}
vec2 map(vec3 q){vec3 p=body(q),h=head(p);
 vec2 d=vec2(box(h,vec3(.47,.35,.37),.19),1.);
 d=u(d,vec2(box(h-vec3(0.,-.01,.27),vec3(.375,.235,.135),.12),2.));
 vec3 e=vec3(abs(h.x)-.49,h.yz);d=u(d,vec2(box(e,vec3(.05,.13,.13),.045),3.));
 d=u(d,vec2(cap(h,vec3(0.,.3,0.),vec3(0.,.5,0.),.018),4.));d=u(d,vec2(length(h-vec3(0.,.54,0.))-.055,5.));
 d=u(d,vec2(cap(p,vec3(0.,.1,0.),vec3(0.,.3,0.),.1),4.));
 float t=box(p-vec3(0.,-.14,0.),vec3(.33,.28,.24),.16);t=smin(t,length((p-vec3(0.,-.4,0.))*vec3(1.,1.25,1.15))-.21,.2);d=u(d,vec2(t,1.));
 vec3 c=p-vec3(0.,-.08,.235);d=u(d,vec2(max(length(c.xy)-.105,abs(c.z)-.02)-.008,6.));
 float s=sign(p.x),w=E*step(0.,p.x);vec3 a=vec3(abs(p.x),p.yz);
 vec3 el=mix(vec3(.49,-.2,.04+W*.1*sin(T*5.+s*1.57)),vec3(.62,.12,.05),w),ha=mix(vec3(.46,-.4,.17+W*.13*sin(T*5.+s*1.57)),vec3(.7+.09*sin(T*5.),.46,.08),w);
 d=u(d,vec2(length(a-vec3(.4,.03,0.))-.095,3.));d=u(d,vec2(min(cap(a,vec3(.42,.02,0.),el,.055),cap(a,el,ha,.06)),1.));d=u(d,vec2(length(a-ha)-.09,3.));
 return d;}
vec3 nor(vec3 p){vec2 e=vec2(.0015,0.);return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x));}
void main(){vec2 v=(gl_FragCoord.xy*2.-R)/min(R.y,R.x*1.05);vec3 o=vec3(0.,.12,4.6),d=normalize(vec3(v*.96,-4.));d.yz*=r(.03);
 float t=3.2,m=0.,near=9.;for(int i=0;i<64;i++){vec2 h=map(o+d*t);near=min(near,h.x/t);if(h.x<.001){m=h.y;break;}t+=h.x*.92;if(t>6.5)break;}
 float px=1.4/min(R.y,R.x);
 vec2 g=(v-vec2(0.,-.86))/vec2(.42,.055);float sh=.24*smoothstep(1.,0.,length(g));
 if(m<.5){gl_FragColor=vec4(0.,0.,0.,sh);return;}
 vec3 p=o+d*t,n=nor(p),l=normalize(vec3(-.6,.9,.9));float k=max(dot(n,l),0.),f=pow(1.-max(dot(n,-d),0.),3.),sp=pow(max(dot(reflect(d,n),l),0.),40.);
 float ao=clamp(map(p+n*.12).x/.12,.35,1.);vec3 ivory=mix(vec3(.93,.9,.87),vec3(.62,.6,.62),N),c=ivory;
 if(m>1.5)c=vec3(.055,.05,.065);if(m>2.5)c=mix(C,vec3(.2,.05,.08),.25);if(m>3.5)c=vec3(.33,.32,.35);
 vec3 lit=c*(.42+.18*n.y+.62*k)*ao+sp*(m>1.5&&m<2.5?.55:.22)+f*(m<2.5&&m>1.5?.22:.12);
 vec3 b=body(p);float hb=pow(.5+.5*sin(T*(2.+W*3.)),6.);
 if(m>1.5&&m<2.5){vec3 h=head(b);if(h.z>.2){float bl=smoothstep(.0,.07,abs(mod(T+1.,4.6)-.12));vec2 q=vec2(abs(h.x)-.155,h.y+.0-W*.012*sin(T*3.));
  float open=mix(.095,.028,N);float e=length(q/vec2(.058,max(open*bl,.008)));float gl=smoothstep(1.12,.9,e)+.28*exp(-max(e-1.,0.)*1.6);
  float sm=abs(length((h.xy-vec2(0.,-.075))/vec2(1.,.75))-.06);gl+=smoothstep(.014,.005,sm)*step(h.y,-.095)*(1.-N);lit+=mix(C,vec3(1.),.3)*gl*1.15;}}
 if(m>4.5&&m<5.5)lit=C*(.65+.6*hb)+sp*.4;if(m>5.5){float q=length(b.xy-vec2(0.,-.08));lit=mix(C*.45,mix(C,vec3(1.),.35),(.25+.75*hb)*smoothstep(.11,.03,q));}
 gl_FragColor=vec4(pow(clamp(lit,0.,1.),vec3(.9)),1.);}`;

export function createRobot(box) {
  const canvas = box.querySelector('canvas'), gl = canvas.getContext('webgl', {alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power'});
  const flat = () => { box.classList.add('flat'); canvas.hidden = true; return {set() {}, show() {}}; };
  if (!gl) return flat();
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(type); gl.shaderSource(s, source); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); gl.attachShader(program, s); }
  gl.linkProgram(program); if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return flat();
  gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(program, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(program, 'a'), 2, gl.FLOAT, false, 0, 0);
  const at = Object.fromEntries([...'RLTYWECN'].map(n => [n, gl.getUniformLocation(program, n)]));
  const still = matchMedia('(prefers-reduced-motion:reduce)');
  const goal = {x: 0, y: 0, yaw: -.32, work: 0, wave: 0, tired: 0}, now = {...goal};
  let drag = null, visible = false, last = 0, clock = 1, frame = 0, color = [.95, .3, .4];
  const colors = {laeuft: [.95, .25, .38], freigabe: [.98, .45, .52], limit: [.95, .65, .25], pausiert: [.95, .65, .25], fehler: [1, .2, .2], frei: [.85, .3, .42]};
  function draw(time) {
    frame = 0; if (!visible || document.hidden) return;
    const quiet = still.matches;
    if (!quiet) frame = requestAnimationFrame(draw);
    if (!quiet && time - last < 31) return; // rund 30 Bilder pro Sekunde reichen
    const dt = Math.min((time - last) / 1000, .1); last = time; if (!quiet) clock += dt;
    for (const k in goal) now[k] += (goal[k] - now[k]) * (quiet ? 1 : Math.min(1, dt * 6));
    const scale = Math.min(devicePixelRatio * 1.5, 2), w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
    if (!w || !h) return; if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.uniform2f(at.R, w, h); gl.uniform2f(at.L, now.x, now.y); gl.uniform1f(at.T, clock); gl.uniform1f(at.Y, now.yaw); gl.uniform1f(at.W, now.work); gl.uniform1f(at.E, now.wave); gl.uniform1f(at.N, now.tired); gl.uniform3fv(at.C, color); gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  const wake = () => { if (!frame && visible) { last = performance.now() - 40; frame = requestAnimationFrame(draw); } };
  addEventListener('pointermove', e => { if (still.matches && !drag) return; const b = canvas.getBoundingClientRect(); if (!b.width) return;
    if (drag) goal.yaw = drag.yaw - (e.clientX - drag.x) / 130; goal.x = Math.max(-1, Math.min(1, -(e.clientX - b.x - b.width / 2) / 500)); goal.y = Math.max(-1, Math.min(1, -(e.clientY - b.y - b.height / 2) / 500)); if (drag) wake(); });
  box.addEventListener('pointerdown', e => { drag = {x: e.clientX, yaw: goal.yaw}; box.setPointerCapture(e.pointerId); });
  for (const n of ['pointerup', 'pointercancel']) box.addEventListener(n, () => { drag = null; });
  document.addEventListener('visibilitychange', wake); new ResizeObserver(wake).observe(canvas); still.addEventListener('change', wake);
  canvas.addEventListener('webglcontextlost', () => { visible = false; flat(); });
  return {set(state) { color = colors[state] ?? colors.frei; Object.assign(goal, {work: state === 'laeuft' ? 1 : 0, wave: state === 'freigabe' ? 1 : 0, tired: ['limit', 'pausiert'].includes(state) ? 1 : 0}); wake(); }, show(on) { visible = on; wake(); }};
}
