#include <metal_stdlib>
using namespace metal;
struct V {float4 p;float4 c;float4 u;};
struct Out {float4 p [[position]];float4 c;float4 u;float mode;};
constexpr sampler s(coord::normalized, address::clamp_to_edge, filter::linear, mip_filter::linear);
vertex Out scene(const device V *v [[buffer(0)]],uint i[[vertex_id]]){
 V a=v[i];float w=a.p.z;
 return {float4((a.p.x/540.-1.)*w,(1.-a.p.y/960.)*w,0.5*w,w),a.c,a.u,a.p.w};
}
float hash(float2 p) {
 float3 q=fract(p.xyx*float3(.1031,.1030,.0973));
 q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);
}
float noise(float2 p){
 float2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+float2(1,0)),f.x),mix(hash(i+float2(0,1)),hash(i+1),f.x),f.y);
}
fragment half4 paint(Out a[[stage_in]],texture2d<float> tex[[texture(0)]],constant float &t[[buffer(0)]]){
 float2 uv=a.u.xy,q=2*uv-1;
 float3 col=a.c.rgb;
 float alpha=a.c.w,z=a.u.z,r=length(q);
 int m=int(a.mode+.5);
 bool add=false;
 if(m==0||m==1||m==9||m==10){
    float4 b=tex.sample(s,uv);
    col*=b.rgb;alpha*=b.a;
    if(m==1||m==10){
        float band=abs(fract((a.p.x+.54*a.p.y)*.00048-t*.29)-.5);
        col+=float3(.32,.36,.41)*exp(-band*band*330.);
        col*=1.045;
        if(m==10) alpha*=smoothstep(z-.07,z+.07,hash(floor(a.p.xy/3.))*.58+.42*uv.y);
    }
    if(m==9){
        float l=col.r*smoothstep(.64,.95,uv.y);
        col+=l*l*float3(.35,.18,.035)*(.6+.4*sin(t*2.3+floor(a.p.x/14.)));
    }
 }else if(m==2){
    alpha*=max(0.,exp(-r*r*5.)-.00675);add=true;
 }else if(m==3){
    alpha*=max(0.,1.-q.y*q.y);add=true;
 }else if(m==4){
 }else if(m==5){
    float2 ab=abs(q);alpha*=max(0.,1.-r)*(.8*exp(-r*r*37.)+exp(-min(ab.x,ab.y)*53.));add=true;
 }else if(m==6){
    alpha*=(1.-smoothstep(.22,1.,r));
 }else if(m==7){
    float p=fract(atan2(q.x,-q.y)*.159154943+1.);
    alpha*=(1.-smoothstep(a.u.w,a.u.w+.012,abs(r-.94)))*step(p,z);
 }else if(m==8){
    alpha*=max(0.,1.-r)*max(0.,1.-r)*max(0.,1.-r);add=true;
 }
 return half4(half3(alpha*col),add?0.h:half(alpha));
}
struct Screen {float4 p[[position]];};
vertex Screen screen(uint i[[vertex_id]]){
 float2 a=float2((i<<1)&2,i&2);return {float4(a*2.-1.,0,1)};
}
float gate(float t,float l,float h,float d){return smoothstep(l,l+d,t)*(1.-smoothstep(h-d,h,t));}
fragment half4 compose(Screen in[[stage_in]],texture2d<float> tex[[texture(0)]],texture2d<float> boat[[texture(1)]],constant float2 &clock[[buffer(0)]]){
 float t=clock.x,H=clock.y;
 float2 xy=in.p.xy,uv=xy/float2(1080,1920),su=uv;
 float d=(xy.y-H)/(1920.-H);
 float ripple=0.;
 float3 water=0.;
 if(d>0.){
    float depth=.08+d;
    float2 wp=float2((uv.x-.5)*11./depth,52./depth+t*1.25);
    ripple=noise(wp)-.5+.54*(noise(wp*2.6+t)-.5)+.3*(noise(wp*6.-t)-.5);
    su.y=(H-(d*1.62+.9*d*d)*490.)/1920.+depth*ripple*.151;
    su.x+=ripple*depth*.097;
    float shine=pow(max(.0,1.-abs(uv.x-.5)*3.5),4.);
    water=float3(.015,.079,.094)*(.4+.55*d+.48*ripple)+float3(.97,.66,.3)*shine*smoothstep(.32,.64,ripple)*.75;
 }
 float lod=d>0.?min(2.,d*2.1):0.;
 float3 col=tex.sample(s,su,level(lod)).rgb;
 float3 gloss=tex.sample(s,su,level(3.)).rgb;
 float3 halo=tex.sample(s,su,level(5.4)).rgb;
 col+=.135*max(gloss-.41,0.)+.23*max(halo-.28,0.);
 if(d>0.) col=water+col*(.78-.42*d+ripple*.3);
 float boatOpacity=gate(t,13.56,25.2,1.12)+gate(t,46.3,60.6,2.);
 if(boatOpacity>0.){
   float bt=t<32.?t-14.:t-46.;
   float bx= t<32.?115.+bt*32.:435.+bt*25.;
   float by=H+109.+8.*sin(t*.61)+3.*sin(2.*t);
   float w=301.+34.*sin(bt*.24);
   float2 b=xy-float2(bx,by);
   b.y+=.019*b.x*sin(t*1.63);
   float f=b.y>0.?-.94:1.;
   float2 bu=float2(b.x/w+.5,.956+b.y*f*3./w);
   if(f<0.) {bu.x+=.111*ripple;bu.y+=ripple*.21;}
   if(all(bu>=0.) && all(bu<1.)){
      float4 samp=boat.sample(s,bu,level(2.55));
      col=mix(col,samp.rgb,samp.a*boatOpacity*(f>0.?1.:.4));
   }
   col+=float3(1.,.71,.25)*boatOpacity*.23*exp(-b.y*b.y*.075-b.x*b.x*.000043);
 }
 float2 cc=uv-.5;
 col*=1.03-.47*dot(cc,cc);
 col+=.012*(hash(xy)-.5);
 col=1.-(1.-min(col,.82))*exp(-max(col-.82,0.)*4.7);
 col*=.99-.15*smoothstep(58.5,59.,t);
 return half4(half3(col),1.h);
}
