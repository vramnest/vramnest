import * as T from 'three';
export{T};
// Photo-studio lighting: a dark room with soft boxes, so glossy parts get clean, long highlights.
export function studio(cv,{fov=32,bg=0,boxes=[],shadow=true,max=1.75}={}){
  const R=new T.WebGLRenderer({canvas:cv,antialias:true,powerPreference:'high-performance'});R.toneMapping=T.ACESFilmicToneMapping;R.shadowMap.enabled=shadow;R.shadowMap.type=T.PCFSoftShadowMap;
  const S=new T.Scene();S.background=new T.Color(bg);const cam=new T.PerspectiveCamera(fov,1,.1,200);
  const E=new T.Scene();E.background=new T.Color(0x020203);for(const[x,y,z,w,h,c,i]of boxes){const m=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(c).multiplyScalar(i),side:T.DoubleSide}));m.position.set(x,y,z);m.lookAt(0,0,0);E.add(m)}
  const pm=new T.PMREMGenerator(R);S.environment=pm.fromScene(E,.02).texture;pm.dispose();
  const o={R,S,cam,W:1,H:1,onsize:null,size(){const w=cv.clientWidth,h=cv.clientHeight,d=Math.min(max,devicePixelRatio||1);if(w===o.W&&h===o.H&&d===o.d)return;o.W=w;o.H=h;o.d=d;R.setPixelRatio(d);R.setSize(w,h,false);cam.aspect=w/h;cam.updateProjectionMatrix();o.onsize?.()},
    run(fn){let on=true,last=0;new IntersectionObserver(e=>on=e[0].isIntersecting).observe(cv);R.setAnimationLoop(ms=>{if(!on||!cv.clientWidth)return;const dt=Math.min(.3,(ms-last)/1000);last=ms;o.size();fn(dt,ms/1000);R.render(S,cam)})}};
  return o}
export function orbit(el,{yaw=0,pitch=.4,lo=.08,hi=1.3}={}){const o={yaw,pitch,ty:yaw,tp:pitch,held:false,moved:0};let x=0,y=0;el.style.touchAction='pan-y';el.style.cursor='grab';
  el.addEventListener('pointerdown',e=>{o.held=true;o.moved=0;x=e.clientX;y=e.clientY;el.setPointerCapture(e.pointerId);el.style.cursor='grabbing'});
  el.addEventListener('pointermove',e=>{if(!o.held)return;const a=e.clientX-x,b=e.clientY-y;x=e.clientX;y=e.clientY;o.moved+=Math.abs(a)+Math.abs(b);o.ty-=a*.006;o.tp=Math.min(hi,Math.max(lo,o.tp+b*.005))});
  const up=()=>{o.held=false;el.style.cursor='grab'};el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
  o.step=dt=>{const k=1-Math.exp(-dt*6);o.yaw+=(o.ty-o.yaw)*k;o.pitch+=(o.tp-o.pitch)*k};return o}
export function glow(color,s=1){const c=document.createElement('canvas');c.width=c.height=128;const g=c.getContext('2d'),r=g.createRadialGradient(64,64,0,64,64,64);r.addColorStop(0,'rgba(255,255,255,.9)');r.addColorStop(.18,'rgba(255,255,255,.35)');r.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=r;g.fillRect(0,0,128,128);const m=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(c),color,blending:T.AdditiveBlending,depthWrite:false,transparent:true}));m.scale.setScalar(s);return m}
export const ease=(a,b,x)=>{x=Math.min(1,Math.max(0,(x-a)/(b-a)));return x*x*(3-2*x)};
export const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
