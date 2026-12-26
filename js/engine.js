// Candleglow editing engine: runs in a background worker, or on the page if workers are blocked.
function createEngine(){
// Candle-glow style. Pixel arithmetic only: no AI, no network.
const F32=Float32Array;
const ss=(v,lo,hi)=>{let t=(v-lo)/(hi-lo);t=t<0?0:t>1?1:t;return t*t*(3-2*t)};
const TO=new F32(256);for(let i=0;i<256;i++){const c=i/255;TO[i]=c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4)}
const OUT=new Uint8ClampedArray(16385);for(let i=0;i<16385;i++){const c=i/16384;OUT[i]=255*(c<=.0031308?12.92*c:1.055*Math.pow(c,1/2.4)-.055)+.5|0}
const CB=new F32(65538);for(let i=0;i<65538;i++){const t=i/65536;CB[i]=t>.008856?Math.cbrt(t):7.787*t+16/116}
const fw=t=>{t*=65536;const i=t<0?0:t>65535?65535:t|0,f=t-i;return CB[i]+(CB[i+1]-CB[i])*f};
const iv=t=>t>.206893?t*t*t:(t-16/116)/7.787;
const ref=(i,n)=>{if(n===1)return 0;while(i<0||i>=n)i=i<0?-i:2*n-2-i;return i};
function gauss(src,W,H,sig){
  if(sig<.25)return src.slice();
  const r=Math.max(1,Math.round(sig*4)),k=new F32(2*r+1);let s=0;
  for(let i=-r;i<=r;i++)s+=k[i+r]=Math.exp(-i*i/(2*sig*sig));for(let i=0;i<k.length;i++)k[i]/=s;
  const t=new F32(W*H),o=new F32(W*H),p=new F32(W+2*r);
  for(let y=0;y<H;y++){const q=y*W;for(let x=-r;x<W+r;x++)p[x+r]=src[q+ref(x,W)];
    for(let x=0;x<W;x++){let v=0;for(let i=0;i<=2*r;i++)v+=p[x+i]*k[i];t[q+x]=v}}
  for(let y=0;y<H;y++){const q=y*W;for(let i=-r;i<=r;i++){const z=ref(y+i,H)*W,c=k[i+r];for(let x=0;x<W;x++)o[q+x]+=t[z+x]*c}}
  return o}
function box(src,W,H,n){
  const r=n>>1,t=new F32(W*H),o=new F32(W*H);
  for(let y=0;y<H;y++){const q=y*W;let s=0;for(let i=-r;i<=r;i++)s+=src[q+ref(i,W)];
    for(let x=0;x<W;x++){t[q+x]=s/n;s+=src[q+ref(x+r+1,W)]-src[q+ref(x-r,W)]}}
  const c=new Float64Array(W);for(let i=-r;i<=r;i++){const z=ref(i,H)*W;for(let x=0;x<W;x++)c[x]+=t[z+x]}
  for(let y=0;y<H;y++){const q=y*W,a=ref(y+r+1,H)*W,b=ref(y-r,H)*W;for(let x=0;x<W;x++){o[q+x]=c[x]/n;c[x]+=t[a+x]-t[b+x]}}
  return o}
function ext(src,W,H,r,max){
  const t=new F32(W*H),o=new F32(W*H),f=max?Math.max:Math.min;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){let v=src[y*W+x];for(let i=-r;i<=r;i++){const z=x+i;if(z>=0&&z<W)v=f(v,src[y*W+z])}t[y*W+x]=v}
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){let v=t[y*W+x];for(let i=-r;i<=r;i++){const z=y+i;if(z>=0&&z<H)v=f(v,t[z*W+x])}o[y*W+x]=v}
  return o}
function toLab(d,N){const L=new F32(N),a=new F32(N),b=new F32(N);
  for(let i=0,j=0;i<N;i++,j+=4){const R=TO[d[j]],G=TO[d[j+1]],B=TO[d[j+2]];
    const x=fw((.412453*R+.35758*G+.180423*B)/.950456),Yv=.212671*R+.71516*G+.072169*B,y=fw(Yv),z=fw((.019334*R+.119193*G+.950227*B)/1.088754);
    L[i]=Yv>.008856?116*y-16:903.3*Yv;a[i]=500*(x-y);b[i]=200*(y-z)}
  return[L,a,b]}
const med=v=>{v.sort((p,q)=>p-q);return v.length?v[v.length>>1]:0};
// a flame: small, tall, near-white, with a lit warm candle under it that is narrower than its surroundings
function flames(L,a,b,W,H){
  const N=W*H,seen=new Uint8Array(N),out=[],st=[];const hot=i=>L[i]>93&&b[i]>-3&&a[i]>-9;
  for(let s=0;s<N;s++){if(seen[s]||!hot(s))continue;
    let n=0,x0=W,x1=0,y0=H,y1=0,sx=0,sy=0;st.push(s);seen[s]=1;
    while(st.length){const i=st.pop(),x=i%W,y=i/W|0;n++;sx+=x;sy+=y;if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
      for(let dy=-1;dy<2;dy++)for(let dx=-1;dx<2;dx++){const X=x+dx,Y=y+dy;if(X<0||Y<0||X>=W||Y>=H)continue;const j=Y*W+X;if(!seen[j]&&hot(j)){seen[j]=1;st.push(j)}}}
    const bw=x1-x0+1,bh=y1-y0+1;if(n<1e-5*N||n>2.5e-3*N||bh<1.2*bw||bh<4)continue;
    // follow the candle down: three pieces of a pale, warm, evenly lit body that stands out from both sides
    let ok=0,cx=Math.round(sx/n);const w=Math.max(1,bw/3|0),seg=Math.max(3,Math.round(bh*.55)),off=Math.max(4,Math.round(bw*1.5));
    let y=y1+1+Math.max(1,Math.round(bh*.3)),prev=0;
    for(let k=0;k<3&&y+seg<=H;k++,y+=seg){
      let bestx=cx,bv=-1;for(let q=-Math.max(1,bw/2|0);q<=Math.max(1,bw/2|0);q++){const xx=cx+q;if(xx<w||xx>=W-w)continue;let v=0;for(let yy=y;yy<y+seg;yy++)v+=L[yy*W+xx];if(v>bv){bv=v;bestx=xx}}
      const cb=[],cl=[],ls=[],rs=[];
      for(let yy=y;yy<y+seg;yy++){for(let x=bestx-w;x<=bestx+w;x++)if(x>=0&&x<W){cb.push(b[yy*W+x]);cl.push(L[yy*W+x])}
        const i=yy*W+bestx;if(bestx-off>=0)ls.push(Math.abs(L[i-off]-L[i])+Math.abs(b[i-off]-b[i])*.6);if(bestx+off<W)rs.push(Math.abs(L[i+off]-L[i])+Math.abs(b[i+off]-b[i])*.6)}
      const c=med(cl),q=med(cb),e=(ls.length?med(ls):99),f=(rs.length?med(rs):99);
      if(q>8&&q<60&&c>40&&c<97&&Math.min(e,f)>4&&e+f>22&&cl[cl.length*.8|0]-cl[cl.length*.2|0]<26)ok++;cx=bestx}
    if(ok>=2)out.push([sx/n/W,sy/n/H,ok])}
  return out.slice(0,12)}
function cropX(L,a,b,W,H){ // where the lit, detailed products are, 0..1 centre
  const c=new F32(W),z=Math.max(2,W/300|0);
  for(let y=H*.35|0;y<H*.97;y+=z)for(let x=z;x<W-z;x+=1){const i=y*W+x,d=Math.abs(L[i+z]-L[i-z]);c[x]+=Math.min(d,14)*ss(L[i],25,50)*(1-ss(L[i],82,95))*(a[i]>1?1.3:.6)}
  return c}
function bestCrop(c,W,cw){let s=0;for(let i=0;i<cw;i++)s+=c[i];let m=-1,at=0;const tot=c.reduce((p,q)=>p+q,0)||1;
  for(let x=0;x+cw<=W;x++){const mid=Math.abs((x+cw/2)/W-.5),v=s/tot-mid*.2;if(v>m){m=v;at=x}s+=(c[x+cw]||0)-c[x]}
  return W>cw?at/(W-cw):.5}
function edit(d,W,H,o){
  const N=W*H,D=Math.max(W,H),s=D/2241,p=o.p;
  let[L0,a0,b0]=toLab(d,N);
  if(1.5*s>.25){a0=gauss(a0,W,H,1.5*s);b0=gauss(b0,W,H,1.5*s)}
  const found=o.flames||flames(L0,a0,b0,W,H);
  const fl=found.length?found:o.above?[[.3,-.32],[.6,-.32]]:[];
  const h=new Uint32Array(1001);for(let i=0;i<N;i++)h[Math.max(0,Math.min(1000,L0[i]*10|0))]++;
  let q=0,p80=0;for(let c=0;p80<1000;p80++){c+=h[p80];if(c>=.8*N)break}p80/=10;
  const k=Math.max(.75,Math.min(1.35,(58-p80)/16)),k1=Math.min(k,1);
  const L=new F32(N),cool=new F32(N),u=1400/D;
  const F=fl.map(([x,y])=>[x*W*u,y*H*u]);
  const S=8,gw=Math.ceil(W/S)+2,gh=Math.ceil(H/S)+2,gm=new F32(gw*gh);
  for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){let g=0;for(const f of F){const dx=(x*S*u-f[0])*.8,dy=(y*S*u-f[1])*.62;g+=Math.exp(-Math.sqrt(dx*dx+dy*dy)/260)}gm[y*gw+x]=g>1?1:g}
  for(let y=0,i=0;y<H;y++)for(let x=0;x<W;x++,i++){
    const gx=x/S,gy=y/S,ix=gx|0,iy=gy|0,ax=gx-ix,ay=gy-iy,gi=iy*gw+ix;const g=((gm[gi]*(1-ax)+gm[gi+1]*ax)*(1-ay)+(gm[gi+gw]*(1-ax)+gm[gi+gw+1]*ax)*ay)*p.glow;
    const l=L0[i],A=a0[i],B=b0[i];
    const lit=ss(l,10,42)*(1-ss(l,84,95))*ss(B,2,14)*(1-ss(-A,2,9)),w=lit*p.warm;
    const low=ss(l,6,30)*(1-ss(l,60,82)),wood=ss(B,6,14)*(1-ss(l,16,28))*.8*p.warm;
    const c=ss(-A,3,12)*(1-ss(B,2,10))*ss(l,30,55);cool[i]=c;
    let na=A+w*2.8+lit*3.4*g+1.5*wood,nb=B*(1-.13*w)+w*.8+lit*5*g+3*wood;
    na+=lit*p.tint*4;nb-=lit*p.tint*4;
    a0[i]=na*(1-.3*c);b0[i]=nb*(1-.1*c);
    L[i]=l+low*(7*k*p.light+(p.light-1)*4)+lit*g*6*k1-2.5*c*ss(l,70,95)}
  { // clarity: edge-aware local contrast
    const r=Math.max(3,(82*s|0)|1),m=box(L,W,H,r),v=new F32(N);for(let i=0;i<N;i++)v[i]=L[i]*L[i];
    const v2=box(v,W,H,r);for(let i=0;i<N;i++){const e=v2[i]-m[i]*m[i],z=e/(e+60);v[i]=z;v2[i]=m[i]-z*m[i]}
    const A=box(v,W,H,r),B=box(v2,W,H,r);
    for(let i=0;i<N;i++){const f=A[i]*L[i]+B[i];let e=L[i]-f;e=e<-9?-9:e>9?9:e;L[i]+=e*.44*p.sharp*ss(L0[i],8,24)*(1-ss(L0[i],76,92))*(1-cool[i])}}
  { // sharpening on real detail, clamped so edges get no halo
    const qz=Math.max(s,.45),g1=gauss(L,W,H,.9*qz),g2=gauss(L,W,H,2.2*qz);let g3=gauss(L,W,H,2.5*qz);
    for(let i=0;i<N;i++){const e=L[i]-g3[i];g3[i]=e*e}g3=gauss(g3,W,H,2.5*qz);
    const r=s>.6?2:1,lo=ext(L,W,H,r,false),hi=ext(L,W,H,r,true);
    for(let i=0;i<N;i++){const l=L[i];let e=(1.25*(l-g1[i])+.55*(g1[i]-g2[i]))*ss(Math.sqrt(g3[i]),.5,2)*(1-ss(l,88,96))*(1-.8*cool[i])*p.sharp;if(e<0)e*=.75;
      let v=l+e;const a=lo[i]-.7,b=hi[i]+2;L[i]=v<a?a:v>b?b:v}}
  const out=new Uint8ClampedArray(N*4);
  for(let y=0,i=0,j=0;y<H;y++)for(let x=0;x<W;x++,i++,j+=4){
    const fy=(L[i]+16)/116,X=iv(fy+a0[i]/500)*.950456,Yv=L[i]>7.9996?fy*fy*fy:L[i]/903.3,Z=iv(fy-b0[i]/200)*1.088754;
    let R=3.240479*X-1.53715*Yv-.498535*Z,G=-.969256*X+1.875991*Yv+.041556*Z,B=.055648*X-.204043*Yv+1.057311*Z;
    R=OUT[(R<0?0:R>1?1:R)*16384|0];G=OUT[(G<0?0:G>1?1:G)*16384|0];B=OUT[(B<0?0:B>1?1:B)*16384|0];
    let h=0;for(const f of F){const dx=x*u-f[0],dy=(y*u-f[1])*.85,z=dx*dx+dy*dy;if(z<40000)h+=Math.exp(-Math.pow(Math.sqrt(z)/48,1.3))}
    if(h){h=(h>1?1:h)*p.glow;R=255-(255-R)*(1-.22*h);G=255-(255-G)*(1-.12*h);B=255-(255-B)*(1-.05*h)}
    out[j]=R;out[j+1]=G;out[j+2]=B;out[j+3]=255}
  if(!o.crop)return{out,flames:found};
  const e=toLab(out,N),c=cropX(e[0],e[1],e[2],W,H);
  return{out,flames:found,p80,crop45:bestCrop(c,W,Math.min(W,Math.round(H*.8))),crop916:bestCrop(c,W,Math.min(W,Math.round(H*.5625)))}}
if(typeof self!=='undefined'&&typeof window==='undefined')self.onmessage=e=>{const m=e.data;try{const r=edit(new Uint8ClampedArray(m.buf),m.W,m.H,m.o);self.postMessage({id:m.id,W:m.W,H:m.H,buf:r.out.buffer,flames:r.flames,crop45:r.crop45,crop916:r.crop916},[r.out.buffer])}catch(x){self.postMessage({id:m.id,err:String(x&&x.message||x)})}};
return Object.assign(edit,{flames,toLab})}
if(typeof window==='undefined')createEngine();
