// Der Roboter: ein kleiner Raymarching-Shader ohne Bibliothek. Ein kleiner roter Drache mit Flügeln, Glutaugen, Mimik und Funken. Er schaut der Maus nach und zeigt den Zustand.
const FRAG = `precision highp float;
uniform vec2 R,L;uniform float T,Y,W,E,N,S;uniform vec3 C;
mat2 r(float a){float c=cos(a),s=sin(a);return mat2(c,-s,s,c);}
float cap(vec3 p,vec3 a,vec3 b,float q,float w){vec3 d=p-a,e=b-a;float h=clamp(dot(d,e)/dot(e,e),0.,1.);return length(d-e*h)-mix(q,w,h);}
float ell(vec3 p,vec3 r){float k=length(p/r);return k*(k-1.)/length(p/(r*r));}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float smax(float a,float b,float k){return -smin(-a,-b,k);}
float n1(float x){float i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(fract(sin(i*127.1)*43758.5),fract(sin((i+1.)*127.1)*43758.5),f);}
vec3 body(vec3 p){p.y-=.018*sin(T*1.6);p.xz*=r(Y);return p;}
vec3 head(vec3 p){p.y-=.38;p.xy*=r(.03*sin(T*.7)+.10*E);p.xz*=r(L.x*.6);p.yz*=r(L.y*.3+N*.15+W*.03*sin(T*2.));p.y-=.365;return p/1.2;}
float side(vec2 p,vec2 a,vec2 b){vec2 e=normalize(b-a);return dot(p-a,vec2(e.y,-e.x));}
vec2 u(vec2 a,vec2 b){return a.x<b.x?a:b;}
// 1 rote Haut, 1.4 Flügelknochen, 2 Horn, 3 Flughaut, 4 Kralle
// Weit weg genügt eine Hüllkugel. Das spart der Grafikkarte den grössten Teil der Arbeit.
vec2 map(vec3 q){vec3 p=body(q),h=head(p),a=vec3(abs(p.x),p.yz),g=vec3(sqrt(h.x*h.x+.0004),h.yz);float s=sign(p.x),f0;vec2 d=vec2(9.,0.);
 // Kopf
 f0=length(h-vec3(0.,.12,.0))-.60;
 if(f0>.10)d.x=f0*1.1;else{
 float d1=ell(h-vec3(0.,.07,-.02),vec3(.335,.285,.30));
 d1=smin(d1,ell(h-vec3(0.,-.07,.05),vec3(.295,.185,.25)),.12);
 d1=smin(d1,ell(h-vec3(0.,-.095,.255),vec3(.165,.108,.135)),.11);
 d1=smin(d1,ell(g-vec3(.046,-.062,.362),vec3(.030,.022,.022)),.035);
 d1=smin(d1,ell(g-vec3(.215,-.095,.12),vec3(.105,.085,.11)),.08);
 vec3 br=g-vec3(.160,.218,.195);br.xy*=r(.16+.32*S);d1=smin(d1,ell(br,vec3(.085,.017,.040)),.075);
 d=u(d,vec2(d1*1.08,1.));
 vec3 hn=g;float hd=min(cap(hn,vec3(.165,.27,-.07),vec3(.258,.400,-.13),.062,.045),min(cap(hn,vec3(.258,.400,-.13),vec3(.282,.495,-.19),.045,.026),cap(hn,vec3(.282,.495,-.19),vec3(.262,.565,-.24),.026,.004)));
 hd=smin(hd,cap(hn,vec3(.165,.27,-.07),vec3(.258,.400,-.13),.060,.045),.03)+.0028*sin(length(hn-vec3(.13,.2,-.05))*120.);d=u(d,vec2(hd*1.,2.));
 float zk=min(cap(h,vec3(0.,.32,.08),vec3(0.,.425,.035),.036,.005),min(cap(h,vec3(0.,.33,-.06),vec3(0.,.47,-.13),.042,.005),cap(h,vec3(0.,.24,-.22),vec3(0.,.36,-.33),.042,.005)));d=u(d,vec2(zk*1.05,2.));
 // Ohrflossen
 vec3 f=g-vec3(.315,.035,-.05);f.xz*=r(.55);f.xy*=r(-.35-.25*E+.22*N+.25*S);float fo=length((f.xy-vec2(.095,0.))/vec2(.155,.115))-1.,ang=atan(f.y,f.x+.05);
 fo=max(fo*.11+.016*abs(sin(ang*6.))*smoothstep(.02,.2,f.x),abs(f.z-.05*f.x)-.009+.004*cos(ang*12.));d=u(d,vec2(fo*.7,3.));
 }
 // Körper, Arme, Schwanz
 f0=p.y-mix(.50,.80,E);
 if(f0>.10)d.x=min(d.x,f0);else{
 float b1=ell(p-vec3(0.,.10,0.),vec3(.265,.33,.225));b1=smin(b1,ell(p-vec3(0.,-.28,.03),vec3(.335,.31,.285)),.16);
 b1=smin(b1,ell(p-vec3(0.,.42,.0),vec3(.17,.15,.15)),.1);
 float up=E*step(0.,p.x),sw=W*.035*sin(T*3.+s*1.57);
 vec3 sh=vec3(.225,.26,.06),el=mix(vec3(.375,.08,.13+sw),vec3(.45,.25,.14),up),ha=mix(vec3(.30,-.04,.29+sw),vec3(.57+.05*sin(T*5.),.50,.22),up),hv=normalize(ha-el),sd=normalize(cross(hv,mix(vec3(0.,1.,0.),vec3(0.,0.,1.),up)));
 float ar=smin(cap(a,sh,el,.088,.07),cap(a,el,ha,.066,.058),.03);ar=smin(ar,ell(a-ha-hv*.035,vec3(.068)),.03);b1=smin(b1,ar,.05);
 d=u(d,vec2(b1*.92,1.));
 float fx=dot(a-ha,sd),k=clamp(floor(fx/.036+.5),-1.,1.);d=u(d,vec2(cap(a,ha+sd*k*.040+hv*.078,ha+sd*k*.050+hv*(.135-.008*k*k),.021,.004)*.9,4.));
 float sx=.05*sin(T*1.3);float ta=min(cap(p,vec3(-.18,-.36,-.15),vec3(-.56,-.50,-.10),.12,.075),cap(p,vec3(-.56,-.50,-.10),vec3(-.72+sx,-.38,-.06),.075,.035));ta=smin(ta,cap(p,vec3(-.56,-.50,-.10),vec3(-.56,-.50,-.09),.075,.075),.05);d=u(d,vec2(ta,1.));
 vec3 ti=p-vec3(-.745+sx,-.325,-.055);d=u(d,vec2(max(max(abs(ti.x)*.80+abs(ti.y-.02)*(ti.y>.02?.50:.95)-.072,abs(ti.z)-.020-.12*max(.06-abs(ti.x),0.)),-1.)*.7,2.));
 }
 // Flügel
 f0=length(a-vec3(.60,.42,-.20))-.60;
 if(f0>.08)d.x=min(d.x,f0);else{
 vec3 w=a-vec3(.17,.26,-.17);w.xz*=r(-.30-.16*sin(T*1.6)-.12*W*sin(T*6.)-.25*E+.3*N);w.xy*=r(.12*N);
 vec2 A=vec2(0.),B=vec2(.36,.46),t1=vec2(.86,.34),t2=vec2(.74,.02),t3=vec2(.42,-.16);
 float wi=max(max(side(w.xy,A,B)*-1.,side(w.xy,B,t1)*-1.),max(side(w.xy,t1,t2)*-1.,max(side(w.xy,t2,t3)*-1.,side(w.xy,t3,A)*-1.)));
 wi=max(wi,.145-length(w.xy-vec2(.885,.155)));wi=max(wi,.165-length(w.xy-vec2(.625,-.155)));wi=max(wi,.20-length(w.xy-vec2(.20,-.215)));
 float bu=.05*w.x*w.x;wi=max(wi,abs(w.z+bu)-.007);d=u(d,vec2(wi*.7,3.));vec3 wb=vec3(w.xy,w.z+bu);
 float kn=min(cap(wb,vec3(A,0.),vec3(B,0.),.038,.026),min(cap(wb,vec3(B,0.),vec3(t1,0.),.023,.005),min(cap(wb,vec3(B,0.),vec3(t2,0.),.020,.005),cap(wb,vec3(B,0.),vec3(t3,0.),.019,.005))));d=u(d,vec2(kn*.9,1.4));
 d=u(d,vec2(cap(wb,vec3(B,0.),vec3(B+vec2(-.015,.085),.01),.024,.003)*.9,4.));
 }
 return d;}
vec3 nor(vec3 p,float w){vec3 n=vec3(0.);for(int i=0;i<4;i++){float k=float(i);vec3 e=mod(floor(vec3((k+3.)*.5,k*.5,k)),2.)*2.-1.;n+=e*map(p+e*w).x;}return normalize(n);}
float flat2(vec2 p,vec2 b,float q){vec2 d=abs(p)-b+q;return length(max(d,0.))+min(max(d.x,d.y),0.)-q;}
float soft(vec3 d,vec3 c,float w,float h){vec3 k=normalize(c),x=normalize(cross(vec3(0.,1.,0.),k)),y=cross(k,x);float z=dot(d,k);if(z<=0.)return 0.;vec2 q=vec2(dot(d,x),dot(d,y))/z;return smoothstep(.14,-.08,flat2(q,vec2(w,h),.1));}
vec3 env(vec3 d){vec3 c=mix(vec3(.05,.05,.065),vec3(.30,.31,.35),smoothstep(-.35,.9,d.y));
 c+=vec3(1.,.97,.93)*1.9*soft(d,vec3(-.75,.75,.62),.42,.3);c+=vec3(.86,.92,1.)*1.2*soft(d,vec3(1.,.35,.35),.13,.6);return c+C*.22*smoothstep(-.1,-.9,d.y);}
float st(float a,float b,float x){return smoothstep(a,b,x);}

// Schuppen: versetzte Reihen, Rückgabe Rand und Höhe
vec2 scale(vec2 q){q.x+=.5*mod(floor(q.y),2.);vec2 f=fract(q)-vec2(.5,.0);float d=length(f*vec2(1.,.82));return vec2(st(.50,.40,d),f.y);}
void face(vec3 h,float x,inout vec3 c,inout vec3 glow,inout float gl){
 float bl=mod(T+1.,4.6),op=(1.-st(0.,.07,bl)*st(.19,.11,bl))*mix(1.,.50,N)*mix(1.,.86,W);
 vec2 e=vec2(abs(h.x)-.152,h.y-.052);float s=sign(h.x),q=clamp(e.x/.104,-1.4,1.4);e.y-=.012*q;
 float b=sqrt(max(1.-q*q,0.)),hi=b*(.111*op-(1.-op)*.02)-S*.042*(q+1.)*op*b,lo=mix(-.100*b*mix(.7,1.,op),.040*b,E);hi=max(hi,lo);
 float in_=st(-x,x,min(hi-e.y,e.y-lo))*step(abs(q),1.);
 float q2=clamp(e.x/.1135,-1.,1.),b2=sqrt(1.-q2*q2),h2=max(b2*(.111*op-(1.-op)*.02)-S*.042*(q2+1.)*op*b2,mix(-.088*b2,.040*b2,E))+.0105*b2,l2=mix(-.100*b2*mix(.7,1.,op),.040*b2,E)-.0075*b2,ou=st(-x,x,min(h2-e.y,e.y-l2));
 c*=1.-.20*exp(-max(length(e/vec2(1.,1.08))-.108,0.)/.018);c=mix(c,vec3(.050,.004,.010),ou*(1.-in_));
 vec2 i=vec2(e.x-s*L.x*.016-s*W*.010*sin(T*1.7)+.008,e.y-L.y*.012-.002);float ir=length(i*vec2(.84,.78)),an=atan(i.y,i.x);
 vec3 ic=mix(C*C*.38,C*1.15+vec3(.16,.13,.10),st(.045,-.062,i.y))*(.70+.42*n1(an*15.+7.)*st(.022,.055,ir));
 ic+=C*.55*exp(-pow((ir-.034)/.012,2.));ic=mix(ic,C*.07,st(.060,.076,ir));
 float pu=length(i*vec2(1.12,.72)*(1.-.15*W+.1*E));ic=mix(vec3(.006,.004,.008),ic,st(.0345-x*1.5,.0345+x*1.5,pu));
 ic*=mix(.38,1.,st(-.004,.034,hi-e.y));vec2 sp=vec2(i.x*s+.031,i.y-.043);float sg=st(.0255+x,.0255-x,length(sp*vec2(1.,.88)))+.75*st(.0115+x,.0115-x,length(sp-vec2(.060,-.078)));
 c=mix(c,ic+sg*vec3(1.4),in_);gl=max(gl,in_);glow+=C*in_*st(.076,.05,ir)*st(.03,.045,pu)*.42*(.85+.15*sin(T*2.));
 // Maul, Zähnchen, Nüstern
 float ax=abs(h.x),my=-.158+(3.1+.9*E-4.4*S)*ax*ax-.008*exp(-ax*ax*1400.),mw=.185;
 float ml=st(.0046+x,.0034-x,abs(h.y-my)*(1.+.0*ax))*st(mw,mw-.02,ax);
 vec2 z=vec2(ax-.098,my-h.y);float zn=st(-x,x,min(z.y,.0125-abs(z.x)-z.y*.42))*(1.-S);
 if(h.z>.05){c=mix(c,vec3(.09,.006,.012),ml);c=mix(c,vec3(1.,.96,.88),zn);
 vec2 no=vec2(ax-.047,h.y+.058);no*=r(.5);float nl=length(no*vec2(1.,1.9));if(h.z>.3){c=mix(c,vec3(.10,.006,.01),st(.0165+x,.0165-x,nl));glow+=C*W*.5*st(.0165,.004,nl)*(.7+.3*sin(T*5.));}}
}
void main(){vec2 v=(gl_FragCoord.xy*2.-R)/min(R.y,R.x*1.12);vec3 o=vec3(0.,.1,6.2),d=normalize(vec3(v.x*1.24,v.y*1.28-.02,-5.6));
 float px=2.5/min(R.y,R.x*1.12)/5.6,t=5.,m=0.,al=1.,near=1e3,nt=0.,nm=0.;
 // Funken steigen auf
 vec3 fk=vec3(0.);for(int i=0;i<9;i++){float j=float(i),ph=fract(T*(.05+.017*mod(j*3.,4.))*(1.+W*1.2)+j*.37),se=j*2.4;vec2 fp=vec2((.36+.52*fract(j*.618))*(mod(j,2.)*2.-1.)+.07*sin(T*.9+se),-.45+1.45*ph);float l=length(v-fp),z=.0055+.004*fract(j*.77);fk+=mix(C,vec3(1.,.75,.45),.45)*(st(z,z*.35,l)*1.2+.30*exp(-l*l/(z*z*14.)))*st(0.,.12,ph)*st(1.,.55,ph)*(.6+.4*sin(T*6.+se))*(1.-.8*N);}
 float fa=clamp(max(fk.r,max(fk.g,fk.b)),0.,1.);
 for(int i=0;i<100;i++){vec2 h=map(o+d*t);if(h.x<.0007){m=h.y;break;}float k=h.x/(t*px);if(k<near){near=k;nt=t;nm=h.y;}t+=h.x*.88;if(t>7.2)break;}
 if(m<.5){if(near>1.){gl_FragColor=vec4(min(fk,1.),fa);return;}m=nm;t=nt;al=1.-near;}
 vec3 p=o+d*t,n=nor(p,.0012),b=body(p),h=head(b);float x=px*t*.8;
 bool hd=m<1.2&&h.y>-.275&&abs(h.x)<.37&&(h.z>-.10||h.y>.02)&&(h.y>-.21||length(h.xz)>.145);
 vec3 key=normalize(vec3(-.55,.7,.80)),rim=normalize(vec3(.95,.3,-.4)),rl=normalize(vec3(-.9,.35,-.55));
 // Schuppen als feines Relief
 float se=0.,sv=0.;if(m<1.5){vec2 uv=hd?vec2(atan(h.x,h.z+.1)*8.5,h.y*27.):vec2(atan(b.x,b.z)*8.,b.y*24.);vec2 sc=scale(uv);
  se=hd?st(.10,.30,length(vec2(h.x*.8,(h.y-.02))-vec2(0.,-.02))-.06)*st(-.16,.10,h.y+abs(h.x)*.4):1.;if(!hd)se=st(.17,.215,abs(b.x))*(1.-st(.235,.275,abs(b.x))*st(-.16,-.10,b.y));se*=.9;sv=sc.x;n=normalize(n+vec3(0.,(sc.y-.45)*.30*se,0.));}
 float ao=1.,sh=1.,kd=dot(n,key);
 for(int i=0;i<11;i++){float j=float(i),k=i<4?.016+.016*j*(j+1.6):.05*(j-3.);float q=map(i<4?p+n*k:p+n*.012+key*k).x;if(i<4)ao-=max(k-q,0.)*1.7/(1.2+j*.6);else sh=min(sh,.5+.5*q/(.14*k));}
 ao=clamp(ao,.15,1.);sh=st(0.,1.,sh);
 vec3 e=reflect(d,n),c,glow=vec3(0.);float nv=max(dot(n,-d),0.),f=pow(1.-nv,5.),g=0.;
 float ra=pow(max(dot(n,rim),0.),2.),rb=pow(max(dot(n,rl),0.),2.);vec3 sky=mix(vec3(.17,.12,.12),vec3(.38,.39,.45),n.y*.5+.5);
 vec3 lit=vec3(1.,.96,.91)*max((kd+.25)/1.25,0.)*mix(.3,1.,sh)*1.08+sky*ao*1.1+vec3(.8,.85,1.)*ra*.5+vec3(1.,.6,.45)*rb*.45;
 vec3 hf=normalize(key-d);float gs=pow(max(dot(n,hf),0.),46.);
 if(m<1.5){vec3 k=mix(vec3(.42,.006,.018),vec3(.86,.030,.034),st(-.5,.9,n.z+.35*n.y));
  k=mix(k,k*mix(.52,1.12,sv),se*.85);
  if(hd){float mu=st(.02,-.05,h.y+.120-1.2*h.x*h.x)*st(.0,.12,h.z);k=mix(k,vec3(1.,.62,.36),mu*.86);k=mix(k,vec3(1.,.20,.10),.35*st(.30,.40,h.z)*(1.-mu));
   k=mix(k,vec3(1.,.30,.22),.5*exp(-dot(vec2(abs(h.x)-.235,h.y+.075)*vec2(13.,18.),vec2(abs(h.x)-.235,h.y+.075)*vec2(13.,18.))));if(h.z>.02)face(h,x,k,glow,g);}
  else if(b.z>.0&&abs(b.x)<.3&&b.y<.5){float bw=.155+.05*st(.3,-.2,b.y),bm=st(bw+.006,bw-.006,abs(b.x))*st(.0,.05,b.z),gr=abs(fract(b.y*10.5+.9*b.x*b.x*10.)-.5);vec3 bc=vec3(1.,.66,.34)*mix(.62,1.,st(.5,.40,gr));k=mix(k,bc,bm);}
  c=k*lit+(gs*sh*.42+env(e)*(.05+.50*f)*ao)*(1.-g*.8);c+=k*vec3(1.,.25,.12)*.16*pow(1.-nv,2.)*ao;if(g>.0)c=mix(c,k*mix(vec3(1.),lit,.35)+env(e)*.05,g);c+=glow;}
 else if(m<2.5){float y=b.y>.5?length(h-vec3(.0,.2,-.05)):.3;vec3 k=mix(vec3(.42,.12,.06),vec3(1.,.76,.40),st(.14,.42,y));c=k*lit+(gs*.5*sh+env(e)*(.06+.5*f))*ao;}
 else if(m<3.5){float bk=max(dot(-n,key),0.);vec3 wq=vec3(abs(b.x)-.52,b.y-.70,0.);float wl=length(wq.xy),wn=n1(atan(wq.y,wq.x)*26.+3.*wl);vec3 k=mix(vec3(.62,.035,.03),vec3(1.,.40,.10),st(.06,.55,wl+.10*wn));k*=.82+.30*wn;c=k*lit*.85+vec3(1.,.36,.10)*(.16+.30*bk)+(gs*.25*sh+env(e)*(.03+.4*f))*ao;}
 else c=vec3(.98,.88,.72)*lit+(gs*.6*sh+env(e)*(.07+.5*f))*ao;
 c=c*(1.+c*.12)/(1.+c*.42);c=pow(clamp(c,0.,1.),vec3(.4545*1.14));
 c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5)-.5)/255.;
 float a=al*st(-.72,-.38,p.y);c=clamp(c,0.,1.)*a+min(fk,1.)*(1.-a);gl_FragColor=vec4(c,a+fa*(1.-a));}`;

const TAU = Math.PI * 2;
/** Das Übersetzen des Roboters kann ohne Grafikkarte sehr lange dauern. Darum steht die Seite zuerst mit einem Standbild des Roboters, und das bewegte kommt, wenn es gezeichnet ist. */
export function createRobot(box, glass = () => false) {
  let real = null, state, on = false, asked = false; box.classList.add('flat'); const image = box.querySelector('.glass-dragon');
  /** Der Glas-Drache ist ein Bild. Die gerechnete Figur startet erst, wenn man sie wählt, das spart Strom. */
  const begin = () => { real?.show(on && !glass()); if (glass() || asked) return; asked = true; makeRobot(box, made => { real = made; if (state !== undefined) real.set(state); real.show(on && !glass()); }); };
  requestAnimationFrame(() => setTimeout(begin, 50)); addEventListener('aussehen', begin); image?.addEventListener('animationend', () => { delete image.dataset.move; });
  return {set(s) { state = s; box.dataset.mood = s; real?.set(s); }, show(v) { on = v; real?.show(v && !glass()); }, gesture(name) { if (glass()) { if (image) image.dataset.move = name; } else real?.gesture(name); }};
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
  let lost = false, quality = 3, slow = 0, drag = null, visible = false, last = 0, clock = 1, frame = 0, color = [.95, .3, .4];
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
    const scale = Math.min(devicePixelRatio * 2, quality), w = Math.round(canvas.clientWidth * scale), h = Math.round(canvas.clientHeight * scale);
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
