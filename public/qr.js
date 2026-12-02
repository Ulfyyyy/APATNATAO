/* Small QR code generator: byte mode, error correction level M, versions 1 to 6 (up to 106 bytes of text). */
const QR=(()=>{
  const DATA=[0,16,28,44,64,86,108],ECC=[0,10,16,26,18,24,16],BLK=[0,1,1,1,2,2,4],ALIGN=[0,0,18,22,26,30,34];
  const EXP=new Uint8Array(512),LOG=new Uint8Array(256);
  for(let i=0,x=1;i<255;i++){EXP[i]=x;LOG[x]=i;x<<=1;if(x&256)x^=0x11d}
  for(let i=255;i<512;i++)EXP[i]=EXP[i-255];
  const mul=(a,b)=>a&&b?EXP[LOG[a]+LOG[b]]:0;
  const rs=(data,d)=>{
    let g=[1];
    for(let i=0;i<d;i++){const n=Array(g.length+1).fill(0);g.forEach((c,j)=>{n[j]^=c;n[j+1]^=mul(c,EXP[i])});g=n}
    const r=Array(d).fill(0);
    for(const b of data){const f=b^r.shift();r.push(0);for(let i=0;i<d;i++)r[i]^=mul(g[i+1],f)}
    return r;
  };
  function codewords(text){
    const b=Array.from(new TextEncoder().encode(text));
    let v=1;while(v<=6&&b.length>DATA[v]-2)v++;
    if(v>6)throw new Error("QR text is too long");
    const bits=[],put=(val,n)=>{for(let i=n-1;i>=0;i--)bits.push((val>>>i)&1)};
    put(4,4);put(b.length,8);b.forEach(x=>put(x,8));
    put(0,Math.min(4,DATA[v]*8-bits.length));
    while(bits.length%8)bits.push(0);
    const out=[];for(let i=0;i<bits.length;i+=8)out.push(parseInt(bits.slice(i,i+8).join(""),2));
    for(let p=0xec;out.length<DATA[v];p^=0xec^0x11)out.push(p);
    const k=BLK[v],per=DATA[v]/k,blocks=[],ecs=[];
    for(let i=0;i<k;i++){const d=out.slice(i*per,(i+1)*per);blocks.push(d);ecs.push(rs(d,ECC[v]))}
    const all=[];
    for(let i=0;i<per;i++)blocks.forEach(d=>all.push(d[i]));
    for(let i=0;i<ECC[v];i++)ecs.forEach(e=>all.push(e[i]));
    return {v,all};
  }
  const MASK=[(x,y)=>(x+y)%2===0,(x,y)=>y%2===0,(x,y)=>x%3===0,(x,y)=>(x+y)%3===0,(x,y)=>(Math.floor(y/2)+Math.floor(x/3))%2===0,(x,y)=>(x*y)%2+(x*y)%3===0,(x,y)=>((x*y)%2+(x*y)%3)%2===0,(x,y)=>((x+y)%2+(x*y)%3)%2===0];
  function build(text,forceMask){
    const {v,all}=codewords(text),N=17+4*v;
    const m=Array.from({length:N},()=>Array(N).fill(false)),fn=Array.from({length:N},()=>Array(N).fill(false));
    const set=(x,y,val)=>{m[y][x]=val;fn[y][x]=true};
    const format=(mask,w)=>{
      let r=mask;for(let i=0;i<10;i++)r=(r<<1)^((r>>>9)*0x537);
      const bits=((mask<<10)|r)^0x5412,b=i=>((bits>>>i)&1)===1;
      for(let i=0;i<=5;i++)w(8,i,b(i));
      w(8,7,b(6));w(8,8,b(7));w(7,8,b(8));
      for(let i=9;i<15;i++)w(14-i,8,b(i));
      for(let i=0;i<8;i++)w(N-1-i,8,b(i));
      for(let i=8;i<15;i++)w(8,N-15+i,b(i));
      w(8,N-8,true);
    };
    for(let i=0;i<N;i++){set(6,i,i%2===0);set(i,6,i%2===0)}
    const finder=(cx,cy)=>{for(let dy=-4;dy<=4;dy++)for(let dx=-4;dx<=4;dx++){
      const x=cx+dx,y=cy+dy,d=Math.max(Math.abs(dx),Math.abs(dy));
      if(x>=0&&x<N&&y>=0&&y<N)set(x,y,d!==2&&d!==4)}};
    finder(3,3);finder(N-4,3);finder(3,N-4);
    if(v>=2){const p=ALIGN[v];for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++)set(p+dx,p+dy,Math.max(Math.abs(dx),Math.abs(dy))!==1)}
    format(0,set);
    const bits=[];all.forEach(b=>{for(let i=7;i>=0;i--)bits.push((b>>>i)&1)});
    let k=0;
    for(let right=N-1;right>=1;right-=2){
      if(right===6)right=5;
      for(let vert=0;vert<N;vert++)for(let j=0;j<2;j++){
        const x=right-j,y=((right+1)&2)===0?N-1-vert:vert;
        if(!fn[y][x]&&k<bits.length)m[y][x]=bits[k++]===1;
      }
    }
    const withMask=mask=>{
      const g=m.map(r=>r.slice());
      for(let y=0;y<N;y++)for(let x=0;x<N;x++)if(!fn[y][x]&&MASK[mask](x,y))g[y][x]=!g[y][x];
      format(mask,(x,y,val)=>{g[y][x]=val});
      return g;
    };
    const penalty=g=>{
      let p=0;
      const run=line=>{let c=1;for(let i=1;i<=N;i++){if(i<N&&line[i]===line[i-1])c++;else{if(c>=5)p+=3+c-5;c=1}}};
      const pat=line=>{const s=line.map(x=>x?1:0).join("");for(const q of ["10111010000","00001011101"]){let i=-1;while((i=s.indexOf(q,i+1))>=0)p+=40}};
      for(let y=0;y<N;y++){run(g[y]);pat(g[y])}
      for(let x=0;x<N;x++){const col=g.map(r=>r[x]);run(col);pat(col)}
      for(let y=0;y<N-1;y++)for(let x=0;x<N-1;x++)if(g[y][x]===g[y][x+1]&&g[y][x]===g[y+1][x]&&g[y][x]===g[y+1][x+1])p+=3;
      const dark=g.flat().filter(Boolean).length,t=N*N;
      return p+Math.floor(Math.abs(dark*20-t*10)/t)*10;
    };
    if(forceMask!=null)return withMask(forceMask);
    let best=null,low=Infinity;
    for(let mk=0;mk<8;mk++){const g=withMask(mk),p=penalty(g);if(p<low){low=p;best=g}}
    return best;
  }
  function svg(text,o={}){
    const g=build(text,o.mask),N=g.length,q=4,S=N+2*q;
    let d="";
    g.forEach((r,y)=>{let x=0;while(x<N){if(r[x]){let e=x;while(e<N&&r[e])e++;d+="M"+(x+q)+" "+(y+q)+"h"+(e-x)+"v1h-"+(e-x)+"z";x=e}else x++}});
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+S+" "+S+'" shape-rendering="crispEdges" role="img" aria-label="'+(o.label||"QR code")+'"><rect width="'+S+'" height="'+S+'" fill="#fff"/><path d="'+d+'" fill="#000"/></svg>';
  }
  return {svg,matrix:build};
})();
if(typeof module!=="undefined")module.exports=QR;
