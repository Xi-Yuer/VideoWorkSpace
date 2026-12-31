#import <Foundation/Foundation.h>
#import <Metal/Metal.h>
#include <png.h>
#include <vector>
#include <cmath>
#include <algorithm>
#include <map>
#include <fstream>
#include <string>
using namespace std;
using F=float;
const F arcPi=3.14159265f,tau=2*arcPi;
F t,H;
F sat(F a){return clamp(a,0.f,1.f);}
F mix(F a,F b,F u){return a+(b-a)*u;}
F sm(F a,F b,F x){F p=sat((x-a)/(b-a));return p*p*(3-2*p);}
F S(F a,F b){return sm(a,b,t);}
F gate(F a,F b,F d=.36){return S(a,a+d)*(1-S(b-d,b));}
F R(int a){unsigned x=unsigned(a)*0x31d2359b+823; x=(x^(x>>16))*0x7feb352d;x=(x^(x>>15))*0x846ca68b;return (x^(x>>16))*2.3283064e-10;}
F frac(F x){return x-floorf(x);}
struct P{F x,y,w=1;};
struct C{F r,g,b; C operator*(F x)const{return {r*x,g*x,b*x};}};
C white={1,1,1},gold={1,.73,.34},cream={1,.92,.77},fire={1,.39,.085},ink={.012,.044,.095},light={.51,.88,1};
struct Vertex {F x,y,w,m;F r,g,b,a;F u,v,z,k;};
id<MTLDevice> dev;
id<MTLCommandQueue> queueGPU;
struct Pic {id<MTLTexture> tex; F aspect;};
map<string,Pic> pics;
struct Run{Pic *pic; int start,len;};
vector<Vertex> verts;
vector<Run> runs;
Pic* getpic(const string &s){
 auto it=pics.find(s);if(it!=pics.end())return &it->second;
 string path=s=="river"||s=="boat"||s=="brand"?"assets/"+s+".png":s[0]=='@'?"assets/memories/"+s.substr(1)+".png":"local/tex/"+s+".png";
 png_image im={};im.version=PNG_IMAGE_VERSION;
 if(!png_image_begin_read_from_file(&im,path.c_str())){fprintf(stderr,"Missing %s\n",path.c_str());exit(1);}
 im.format=PNG_FORMAT_RGBA; vector<unsigned char> data(PNG_IMAGE_SIZE(im));
 if(!png_image_finish_read(&im,nullptr,data.data(),0,nullptr)){fprintf(stderr,"%s\n",im.message);exit(1);}
 auto desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatRGBA8Unorm width:im.width height:im.height mipmapped:YES];
 id<MTLTexture> tex=[dev newTextureWithDescriptor:desc];
 [tex replaceRegion:MTLRegionMake2D(0,0,im.width,im.height) mipmapLevel:0 withBytes:data.data() bytesPerRow:4*im.width];
 auto b=[queueGPU commandBuffer];auto e=[b blitCommandEncoder];[e generateMipmapsForTexture:tex];[e endEncoding];[b commit];
 pics[s]={tex,F(im.width)/im.height};png_image_free(&im);return &pics[s];
}
void quad(Pic *pic,int m,P a,P b,P c,P d,C col,F alpha,F z=0,F k=0,F u=0,F v=0,F U=1,F V=1){
 if(alpha<=.0003)return;
 if(!pic)pic=runs.empty()?getpic("river"):runs.back().pic;
 if(runs.empty()||runs.back().pic!=pic)runs.push_back({pic,(int)verts.size(),0});
 runs.back().len+=6;
 auto push=[&](P p,F x,F y){verts.push_back({p.x,p.y,p.w,F(m),col.r,col.g,col.b,alpha,x,y,z,k});};
 push(a,u,v);push(b,U,v);push(c,U,V);push(a,u,v);push(c,U,V);push(d,u,V);
}
void rect(int m,F x,F y,F w,F h,C col,F a,F rad=0,Pic* pic=nullptr,F z=0,F k=0){
 if(a<=.0003)return;
 F co=cosf(rad)*.5,si=sinf(rad)*.5;
 auto pt=[&](F X,F Y)->P{return {x+co*X-si*Y,y+si*X+co*Y};};
 quad(pic,m,pt(-w,-h),pt(w,-h),pt(w,h),pt(-w,h),col,a,z,k);
}
void img(string n,F x,F y,F w,F a=1,int mode=0,C c=white,F angle=0,F z=0){
 if(a<=.0003)return;auto p=getpic(n);rect(mode,x,y,w,w/p->aspect,c,a,angle,p,z);
}
void glow(F x,F y,F w,F h,C c,F a){rect(2,x,y,w,h,c,a);}
void dot(F x,F y,F size,C c,F a){rect(8,x,y,size,size,c,a);}
void star(F x,F y,F size,F a){rect(5,x,y,size,size,cream,a,.067);}
void line(F x,F y,F X,F Y,F w,C c,F a,int mode=3){
 F dx=X-x,dy=Y-y,l=sqrtf(dx*dx+dy*dy)+.0001f,px=-dy*.5*w/l,py=dx*.5*w/l;
 quad(nullptr,mode,{x+px,y+py},{X+px,Y+py},{X-px,Y-py},{x-px,y-py},c,a);
}
void label(int n,F y,F w,F a,F x=540,C c=cream){
 string s="l"+to_string(n); img(s,x+1,y+4,w,a*.92,0,ink);img(s,x,y,w,a,0,c);
}
void orn(F x,F y,F w,F a){
 for(int i:{-1,1}){
   rect(4,x+i*17,y,6,6,gold,a,arcPi/4);
   for(int j=0;j<32;j++)line(x+i*(29+j*w/32),y,x+i*(30+(j+1)*w/32),y,2,gold,a*(1-j/32.f));
 }
 rect(4,x,y,12,12,gold,a,arcPi/4);rect(4,x,y,7,7,ink,a,arcPi/4);
}
void chapter(int n,F y,F w,F a){
 label(n,y,w,a,540,gold);
 for(int i:{-1,1}){F x=540+i*(w/2+34);rect(4,x,y,8,8,gold,a,arcPi/4);line(x+i*14,y,x+i*69,y,1.6,gold,a);}
}
void disk(F x,F y,F r,F a,F prog=1,F width=.012){rect(7,x,y,r*2,r*2,gold,a,0,nullptr,prog,width);}
void count(F start,int n,F y,F size){
 F dt=t-start;if(dt<0||dt>=n)return;
 F p=frac(dt),aa=sm(0,.09,p)*(1-sm(.85,1,p));int i=n-int(dt);
 rect(6,540,y,size*3,size*3,ink,.83);
 disk(540,y,size*1.02,.46,1,.004);
 disk(540,y,size*.927,.88,1-p,.018);
 F ang=-tau*p;F x=540+size*.87*sinf(ang),Y=y-size*.87*cosf(ang);
 star(x,Y,54,1.4);glow(x,Y,80,80,fire,.6);
 img("n"+to_string(i),540,y,size*(i==1?.41:.59)*(1.17-.17*sm(0,.26,p)),aa,1);
}
void background(){
 F mid=gate(23,38.5,2),moon=gate(13.63,25.8,1.06)+gate(47,65,2);
 H=1460+42*sinf(t*.205)+65*mid;
 F z=.028+.008*cosf(.32*t);
 quad(getpic("river"),9,{0,0},{1080,0},{1080,H},{0,H},white,1,0,0,z+.01*sin(t*.25),0,1-z+.01*sin(t*.25),.918);
 rect(4,540,H/2,1080,H,ink,.72*mid+.16*gate(0,14,1));
 F X=540+42*sinf(t*.21),Y=t<30?mix(960,357,S(12.93,14.68))-7*(t-15):341-7*(t-48);
 F size=t<30?245+27*sinf(.49*t):201;
 if(moon>0){
  glow(X,Y,1530,1460,light,.133*moon);
  glow(X,Y,size*2.54,size*2.54,gold,.39*moon);
  img("moon",X,Y,size,moon);disk(X,Y,size*.608,.32*moon,1,.002);
  disk(X,Y,size*.653,.18*moon,1,.003);
 }
 for(int i=0;i<460;i++){
  F x=R(i)*1080+7*sinf(t*.19+i),y=R(i+800)*1110-12*sinf(t*.125);
  F r=R(i+1500),a=(.47+.36*sinf(t*2*r+i))*(1-sm(720,1140,y));
  dot(x,y,3+8*r,cream,a);if(r>.965)star(x,y,24,a*.77);
 }
 F lan=gate(19.7,26.5,1.9)+gate(36,62,3.6);
 if(lan>0)for(int j=0;j<75;j++){
   F u=frac(R(j+7002)+t*(.022+.017*R(j+1050))),s=R(j+5723),x=540+(R(347+j)-.5)*(1030+440*u)+21*sinf(j+t*.64);
   F y=1408-u*1360;
   F a=lan*sm(0,.09,u)*(1-sm(.73,1,u))*(.22+.75*sm(130,399,fabsf(x-540)));
   F w=(7+27*s*s)*(.6+u);glow(x,y,w*4.4,w*5,fire,a*.7);
   rect(4,x,y,w*.65,w*.95,{1,.43,.12},a,.13*sin(j+t));glow(x,y+w*.24,w,w,gold,a);
 }
}
void motes(){
 for(int i=0;i<280;i++){
  F depth=R(i+33),u=frac(R(i+1022)+t*(.02+.063*depth)),x=R(i+451)*1250-85+62*sinf(t*.72+i)+56*cosf(u*7+i);
  F a=sm(.0,.17,u)*(1-sm(.81,1,u))*(.3+.23*sinf(t*2.5+i*7));
  F y=H-u*1560;
  dot(x,y,8+depth*depth*22,gold,a*1.35);
  if(i%6==0)glow(x,y,31,33,fire,a*.28);
 }
}
void lanterns(F amount){
 if(amount<=.001)return;
 for(int side:{-1,1})for(int l=0;l<2;l++){
   F w=l==0?182:92,x=540+side*(l==0?492:361)+14*sinf(t*1.63+side+l);
   F y=(side==1?99:170)+l*133-390*(1-amount)+7*cosf(t*1.65+side);
   line(x-5,-10,x,y,2,gold,amount,4);glow(x,y,w*2.9,w*2.7,fire,.29*amount);
   img("lantern",x,y+w*.18,w,amount,0,white,sin(t*1.7+side)*.05);
 }
}
// Each sheet is a developable strip. The free edge lags the spine as the page turns.
void book(){
 if(t>6.2)return;
 F a=1-S(5.16,6.02),sz=.85+.14*S(0,2)+.35*S(5.1,6);
 F cy=1237+13*cosf(1.7*t)+280*S(5.1,6);
 F yaw=.17*cosf(.76*t),tilt=.41+.085*sinf(t*.97);
 glow(540,cy-67,1130,583,fire,.35*a);
 auto sheet=[&](F turn,F layer,F side,F bend,int id,C tint){
  auto p=[&](F u,F v)->P{
    F ang=side*arcPi*turn+side*bend*(.74*u+.11*v);
    F X=side*405*u*cosf(ang);
    F Y=layer-405*u*side*sinf(ang)-31*sinf(arcPi*u)+13*u;
    F Z=(v-.5)*560;
    F h=Y*cosf(tilt)+Z*sinf(tilt),d=Z*cosf(tilt)-Y*sinf(tilt);
    F k=1-(d*cosf(yaw)-X*sinf(yaw))/1460;
    return {540+sz*(X*cosf(yaw)+d*sinf(yaw))/k,cy+sz*h/k,k};
  };
  Pic *im=id<0?nullptr:getpic("page"+to_string(id));
  for(int i=0;i<36;i++){
    F u=i/36.f,U=(i+1)/36.f;
    F l=.69+.34*sm(0,.26,u)-.28*sinf(turn*arcPi)+.13*sinf(u*arcPi);
    quad(im,id<0?4:0,p(u,0),p(U,0),p(U,1),p(u,1),tint*l,a,0,0,side>0&&turn<.5?u:1-u,0,side>0&&turn<.5?U:1-U,1);
  }
 };
 for(int side:{-1,1}){
   sheet(0,43,side,0,-1,{.34,.096,.04});sheet(0,36,side,0,-1,gold);
   for(int i=7;i>0;i--)sheet(0,i*4,side,0,-1,i%2?C{.66,.37,.14}:C{.91,.69,.34});
   sheet(0,0,side,0,side>0,white);
 }
 for(int i=0;i<7;i++){
  F u=S(-.94+.27*i,1+.27*i);
  if(u>0&&u<1)sheet(u,-2,1,-.66*sinf(u*arcPi),i%2,white);
 }
 glow(540,cy-44,907,312,gold,.17*a);
 for(int i=0;i<221;i++){
  F u=frac(t*.37+R(i+9)),x=540+(R(i*3)-.5)*(500+320*u)+sin(6*u+i)*46;
  dot(x,cy-710*u,9+R(i+401)*18,gold,a*(1-u)*.97);
 }
}
void intro(){
 if(t>5.7)return;
 F a=1-S(4.94,5.52);
 chapter(0,208,167,a);
 img("year",540,376+48*(1-S(0,.79)),358,.99*a,1);
 orn(540,481,215,a);
 F k=S(.28,1.04),u=S(.71,1.72);
 img("q",540,673+(1-k)*71,680,k*a,1);
 img("title",540,862+(1-u)*61,654,u*a,1);
 if(t>1&&t<3)star(137+814*frac((t-1)/2),862,135,sinf((t-1)*arcPi/2));
 label(2,1033,340,gate(3.37,5.34,.37));
 chapter(1,547,193,a);
 F drop=S(0,.45);
 if(t<.45){glow(540,drop*1150,29,85,gold,1);dot(540,drop*1150,35,cream,3);}
 for(int i=0;i<3;i++){
  F r=S(.35+.17*i,1.65+.22*i);
  rect(7,540,1190,1130*r,253*r,gold,(1-r)*.66,0,nullptr,1,.008);
 }
}
void glyph(string s,F x,F y,F w,F yaw,F a){
 if(a<.001)return; Pic* pic=getpic(s);F h=w/pic->aspect;
 auto p=[&](F u,F v,F d)->P{
  F k=1+(d*cosf(yaw)-u*sinf(yaw))/1120;
  return {x+(u*cosf(yaw)+d*sinf(yaw))/k,y+(v+.36f*d)/k,k};
 };
 for(int i=14;i>=0;i--){
  F d=i*1.65;
  quad(pic,i?0:1,p(-w/2,-h/2,d),p(w/2,-h/2,d),p(w/2,h/2,d),p(-w/2,h/2,d),i?(i==14?gold:C{.49f+.19f*cosf(i*.47f),.33,.14}):white,a*(i?sat(2*a-.88):1));
 }
}
void mergeScene(){
 if(t<5.08||t>14.69)return;
 F a=gate(5.08,11.34,.54),m=S(10.9,11.65);
 chapter(3,315,241,a);label(4,457,408,a*(1-S(10.9,11.17)));
 F y=744+7*sinf(2*t);
 for(int i=0;i<2;i++){
   F q=S(5.12+.51*i,5.99+.51*i),side=i?1:-1;
   F x=540+side*(mix(230,111,m)+141*(1-q));
   F v=q*(1-S(11.26,11.61));
   disk(x,y,190,.42*v*(1-m),1,.002);
   disk(x,y,204,.24*v*(1-m),.7,.004);
   glow(x,y,469,463,gold,.115*v);
   glyph("c"+to_string(i),x,y+79*(1-q),mix(i?215:195,i?177:149,m),side*(1.48*(1-q)+.155*sinf(t*2)+.76*sinf(m*arcPi)),v);
 }
 img("plus",540,y,63,gate(5.87,11.13),0,gold);
 count(7.90,3,1113,103);
 F reveal=gate(11.32,14.65,.38);
 F l=S(13.62,14.65);
 if(reveal>0){
  glow(540,731,913,817,gold,.18*reveal);
  glyph("c2",540+147*l,735-42*l,(366+54*(1-S(11.39,12.03)))*(1-.71*l),.19*sinf(2*t)*(1-l),reveal);
  img("pinyin",540,1048,169,gate(11.72,13.95),0,cream);
  chapter(5,1181,252,gate(12.29,14.18));
 }
}
void burst(F time,F x,F y,F distance,int number){
 F dt=t-time;if(dt<0||dt>1.8)return;
 glow(x,y,849,696,gold,.72*expf(-5*dt));
 for(int i=0;i<number;i++){
   F a=R(330+i)*tau,u=1-expf(-dt*(2.7+R(i+44)));
   F d=distance*(.08+.92*R(i+119))*u;
   F X=x+d*cosf(a),Y=y+d*sinf(a)+85*dt*dt;
   F A=sat(1.2-dt*(.68+R(i+1301)));
   F w=R(i+835)*17+5;dot(X,Y,w,gold,A*1.76);
   if(i%17==0)star(X,Y,56,A);
 }
}
void verse(){
 if(t<13.9||t>=24.74)return;
 F a=gate(14.34,23.13,.52);
 rect(6,540,837,1410,1060,ink,.73*a);
 chapter(6,541,262,a);
 for(int i=0;i<5;i++){
  F u=S(14.01+i*.103,14.77+i*.103),x=540+147*(i-2);
  F v=S(19.57+i*.127,20.02+i*.127);
  img("c"+to_string(i==3?2:i==4?6:3+i),x,696+(1-u)*39,119,u*a,1);
  F A=a*(1-v);
  rect(4,x,882,15,15,gold,A*.89,arcPi/4);
  rect(4,x,882,9,9,ink,A,arcPi/4);
  line(x-46,942,x+46,942,2,gold,A*.85);
  img("c"+to_string(i+7),x,879+(1-v)*65,119,v*a,1);
  if(v>0&&v<1)star(x,897-44*v,127,sinf(v*arcPi));
 }
 label(20,1068,251,gate(16,17.56,.18));
 count(17.45,2,1080,88);
 label(7,1055,476,gate(20.12,22.94));
}
void card(int i,F dt,F a){
 if(a<.01)return;
 F d=dt<0?-dt*595:-dt*440;
 F side=i%2?1:-1;
 F x=side*(69+168*dt+193*dt*dt),y=57*sinf(dt*1.82+i)+42*dt;
 F yaw=-side*(.15+dt*.39),roll=.064*side+.047*sinf(dt);
 F W=428,Y=754;
 auto p=[&](F u,F v,F dd)->P{
  F z=d+u*sinf(yaw)+dd+.069*v;
  F k=max(.13f,1+z/1280);
  F X=x+u*cosf(yaw)-dd*sinf(yaw);
  return {540+(X*cosf(roll)-v*sinf(roll))/k,807+(y+X*sinf(roll)+v*cosf(roll))/k,k};
 };
 auto panel=[&](F w,F h,C c,Pic* pic=nullptr,F dz=0){
   quad(pic,pic?0:4,p(-w,-h,dz),p(w,-h,dz),p(w,h,dz),p(-w,h,dz),c,a);
 };
 panel(W/2+21,Y/2+21,{.48,.25,.085},nullptr,15);
 panel(W/2+20,Y/2+20,gold);
 panel(W/2+17,Y/2+17,ink);
 panel(W/2+9,Y/2+9,gold);
 panel(W/2+7,Y/2+7,{1,.96,.88},getpic("@"+to_string(i)));
 auto e=p(-W/2-17,-Y/2-17,0);star(e.x,e.y,94,a*1.4);
}
void memories(){
 if(t<22.3||t>38.8)return;
 F a=gate(23.35,36.85,1.06);
 if(a>0){
  for(int side:{-1,1})for(int j=0;j<9;j++){
    F xp=540,yp=768;
    for(int i=1;i<86;i++){
      F u=i/85.f,rad=u*u*887;
      F x=540+side*rad*(.44+.21*sinf(3*u-t*.57+j*.09));
      F y=768+rad*1.14+rad*.151*sinf(u*6-t*.51+j*.25);
      line(xp,yp,x,y,1.9,gold,a*.47*u);
      xp=x;yp=y;
    }
  }
  for(int i=0;i<640;i++){
    F z=frac(R(i+400)+t*.27),angle=R(i+10)*tau;
    F r=z*z*1150;
    F x=540+r*cosf(angle),y=753+r*sinf(angle);
    line(x,y,x+(x-540)*.031,y+(y-753)*.031,1+z*3,gold,a*z*.86);
  }
  for(int i=5;i>=0;i--){
   F dt=t-(24.86+1.835*i);
   if(dt< -4.85||dt>1.86)continue;
   F vis=a*sm(-4.85,-.84,dt)*(1-sm(.96,1.78,dt));
   card(i,dt,vis);
  }
  for(int i=0;i<6;i++){
    F dt=t-(24.86+1.835*i);F vis=a*(1-sm(.62,.91,fabsf(dt)));
    chapter(24+i,241,i==2||i>=4?277:218,vis);
  }
 }
 F b=gate(35.04,38.7,.69);
 rect(6,540,773,1200,1180,ink,b*.83);
 img("thanks",540,671+69*(1-S(35.08,35.84)),644,b,1);
 orn(540,843,253,b);
 label(12,967,680,b);
 img("seal",540,1121,98,b,0,white,-.06);
 F texta=gate(22.41,35.31,.41);
 rect(6,540,1340,1540,432,ink,.98*texta);
 rect(6,540,1340,1550,429,ink,.76*texta);
 label(8,1340,537,gate(22.43,25.15,.25));
 label(9,1340,587,gate(25.13,28.35,.23));
 label(10,1340,716,gate(28.35,31.89,.22));
 label(11,1340,791,gate(31.89,35.28,.24));
}
// Projection of a spherical shell of burning stars with linear drag and gravity.
void shell(F when,F x,F y,F radius,C color,int seed){
 F dt=t-when;
 if(dt<-.72||dt>3.15)return;
 if(dt<0){
  F u=1+dt/.72;
  for(int j=0;j<58;j++){
    F v=max(0.f,u-j*.0048f);
    F X=mix(540,x,v)+8*sinf(v*8),Y=mix(H,y,1.53*v-.53*v*v);
    dot(X+(R(j)-.5)*j*.37,Y,12+R(j+42)*12,color,(1-j/58.f)*v);
    if(!j)star(X,Y,55,u);
  }
  return;
 }
 F power=expf(-dt*6.6);
 glow(x,y,radius*3.1,radius*3.1,color,power*.65);
 star(x,y,257,power*2);
 for(int j=0;j<205;j++){
  int k=j+seed*761;
  F angle=j*2.39996323f,depth=2*j/205.f-1;
  F r=radius*sqrtf(1-depth*depth)*(.84+.2*R(k))*(j%4?.99:.64);
  F vy=r*sinf(angle),vx=r*cosf(angle);
  F life=1.29+1.79*R(k+4);
  if(dt>life)continue;
  auto position=[&](F age)->P{
   F u=1-expf(-2.12*age);
   F scale=1+depth*u*.21;
   return {x+vx*u*scale,y+vy*u*scale+(64+R(k+34)*34)*age*age,1};
  };
  F strength=(1-sm(.39*life,life,dt))*(.62+.38*sinf(dt*17+k*23));
  C tint=j%6?color:cream;
  auto p=position(dt);
  dot(p.x,p.y,13,tint,2*strength);if(j%7==0)star(p.x,p.y,36,strength);
  for(int h=1;h<=14;h++){
   F age=dt-h*(.012+.022*dt); if(age<=0)break;
   auto q=position(age);
   F a=(1-h/15.f)*strength;
   line(p.x,p.y,q.x,q.y,2.5-.096*h,tint,a*.73);
   if(h%3==0)dot(q.x+4*sinf(h+k),q.y+4*cosf(k),8,cream,a);
   p=q;
  }
 }
}
struct XY{F x,y;};
XY six[7000],seven[7000];
void midnight(){
 if(t<37.65||t>=49.2)return;
 F a=gate(37.68,48.75,.69),b=S(43.32,44.68);
 F y=630+97*(1-S(37.68,38.75))-43*S(44,47);
 F size=1+.068*S(38,43.7)+.33*expf(-6*fabsf(t-44.09f));
 rect(6,540,y,1421,808,ink,.78*a);
 for(int i=0;i<4;i++){
   F x=540+(i-1.5)*194*size;
   F h=size*276;
   if(i==3){
     img("n6",x,y,h*getpic("n6")->aspect,a,10,white,0,mix(-.12,1.12,S(43.34,43.96)));
     img("n7",x,y,h*getpic("n7")->aspect,a,10,white,0,mix(1.11,-.11,S(43.91,44.37)));
     if(t>43.18&&t<44.94)for(int k=0;k<7000;k++){
       F u=sm(43.18+.43*R(k+9),44.46+.46*R(179+k),t);
       if(u<=0||u>=1)continue;
       F ang=R(k+823)*tau,r=powf(sinf(u*arcPi),1.5f)*R(k+1023);
       F X=x+h*mix(.614*six[k].x,.533*seven[k].x,u)+r*(405*cosf(ang)-198);
       F Y=y+h*mix(six[k].y,seven[k].y,u)+r*480*sinf(ang);
       dot(X,Y,5+12*R(k+5),k%6?gold:cream,1.09*sinf(arcPi*u));
     }
   }else{
     string n=i==1?"n0":"n2";img(n,x,y,h*getpic(n)->aspect,a,1);
   }
 }
 chapter(13,324,419,gate(38.05,40.95));
 label(14,941,249,gate(39.69,40.98));
 count(41,3,1004,173);
 F u=gate(44.22,48.2,.54);
 rect(6,540,941,1230,632,ink,u*.74);
 img("wish",540,936+105*(1-S(44.18,44.82)),797,u,1);
 orn(540,1111,304,u);
}
void ending(){
 if(t<48)return;
 F a=S(48.06,48.89),v=S(51.94,52.83);
 F y=701+61*(1-a);
 rect(6,540,y+70,1420,1150,ink,.59*a);
 for(int i=0;i<3;i++){
   F u=S(48.17+.31*i,48.95+.31*i);
   if(i!=1)img(i?"e2":"e0",540+(i-1)*247,y+(1-u)*74,204,u,1);
   else {
    img("e1",540,y-179*v,191,u*(1-S(51.98,52.55)),1,white,-.27*v);
    img("e3",540,y+144*(1-v),210,v,1,white,.22*(1-v));
   }
 }
 if(t>51.89&&t<53.5){
  for(int i=0;i<470;i++){
   F u=sm(51.89,53.16+.29*R(i),t),r=R(i+19)*270,ang=R(i+515)*tau;
   dot(540+r*sinf(ang)*u,715-353*u+r*cosf(ang)*u,13,gold,sinf(arcPi*u));
  }
 }
 label(15,981,365,gate(48.23,50.47,.31));
 label(16,981,372,gate(50.48,52.53,.25));
 label(17,981,271,gate(52.54,54.29,.25));
 F tail=S(54.13,54.85);
 orn(540,925,288,tail);
 img("blessing",540,1027,633,tail,1);
 rect(6,540,1200,1140,463,ink,.74*tail);
 label(18,1161,515,S(55.39,56.03));
 label(19,1275,302,S(55.21,55.8),468,gold);
 F k=S(55.58,55.88);
 img("seal",696,1275,89+145*(1-k),k,0,white,-.081);
}
void poster(){
 background();lanterns(1);motes();book();
 chapter(0,207,184,1);
 img("year",540,376,442,1,1);
 orn(540,501,265,1);
 img("l30",540,617,780,1,1,gold);
 for(int i=0;i<2;i++){
  F x=540+(i?1:-1)*223;
  disk(x,881,194,.45,1,.004);
  glow(x,881,457,417,gold,.137);
  glyph("c"+to_string(i),x,876,i?214:197,i?.12:-.12,1);
 }
 img("plus",540,881,72,1,0,gold);
 star(394,717,76,1.6);star(934,926,84,1.5);
 rect(6,540,1400,1213,350,ink,.93);
 label(4,1397,426,1);
}
void draw(){
 background();
 lanterns(1-S(4.8,6.4)+S(52.81,55.22));
 if(t>42){
   shell(44,235,395,321,gold,1);shell(44.25,872,319,335,{1,.38,.21},2);
   shell(44.76,511,204,246,cream,3);shell(45.02,49,785,342,fire,4);
   shell(45.6,946,833,340,light,5);shell(46.05,345,417,438,{1,.36,.22},6);
   shell(46.59,913,228,331,gold,7);shell(47.1,86,153,265,gold,8);
   shell(54.08,47,550,195,fire*.67,10);shell(54.63,994,393,211,gold*.72,11);
 }
 motes();book();intro();mergeScene();verse();memories();midnight();ending();
 burst(11.43,540,735,581,592);burst(19.59,540,867,444,203);burst(37.6,540,738,655,780);
 burst(44,540,646,741,1630);burst(52.54,540,683,382,252);
}
id<MTLRenderPipelineState> pipeState(id<MTLLibrary> lib,NSString* vs,NSString* fs,MTLPixelFormat fmt,bool blend){
 MTLRenderPipelineDescriptor *desc=[MTLRenderPipelineDescriptor new];
 desc.vertexFunction=[lib newFunctionWithName:vs];desc.fragmentFunction=[lib newFunctionWithName:fs];
 auto a=desc.colorAttachments[0];a.pixelFormat=fmt;a.blendingEnabled=blend;
 a.sourceRGBBlendFactor=MTLBlendFactorOne;a.destinationRGBBlendFactor=MTLBlendFactorOneMinusSourceAlpha;
 NSError *e=nil;auto p=[dev newRenderPipelineStateWithDescriptor:desc error:&e];if(!p){NSLog(@"%@",e);exit(2);}return p;
}
int main(int argc,char **argv){
 bool cover=argc>1 && string(argv[1])=="--cover";
 @autoreleasepool {
  dev=MTLCreateSystemDefaultDevice();if(!dev){fprintf(stderr,"Metal device unavailable\n");return 3;}
  queueGPU=[dev newCommandQueue];NSError* err=nil;
  auto source=[NSString stringWithContentsOfFile:@"src/film.metal" encoding:NSUTF8StringEncoding error:&err];
  auto lib=[dev newLibraryWithSource:source options:nil error:&err];if(!lib){NSLog(@"%@",err);return 4;}
  auto scene=pipeState(lib,@"scene",@"paint",MTLPixelFormatRGBA16Float,true);
  auto finish=pipeState(lib,@"screen",@"compose",MTLPixelFormatBGRA8Unorm,false);
  auto make=[](bool main){
   auto d=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:main?MTLPixelFormatRGBA16Float:MTLPixelFormatBGRA8Unorm width:1080 height:1920 mipmapped:main];
   d.usage=MTLTextureUsageRenderTarget|MTLTextureUsageShaderRead;
   d.storageMode=main?MTLStorageModePrivate:MTLStorageModeShared;
   return [dev newTextureWithDescriptor:d];
  };
  id<MTLTexture> canvas=make(true),dest[3]={make(false),make(false),make(false)};
  auto boat=getpic("boat")->tex;
  ifstream("local/p6",ios::binary).read((char*)six,sizeof six);
  ifstream("local/p7",ios::binary).read((char*)seven,sizeof seven);
  id<MTLCommandBuffer> pending[3]={nil,nil,nil};vector<unsigned char> bytes(1080*1920*4);
  auto flush=[&](int j){
   if(!pending[j])return;
   [pending[j] waitUntilCompleted];
   if(pending[j].error){NSLog(@"%@",pending[j].error);exit(5);}
   [dest[j] getBytes:bytes.data() bytesPerRow:4320 fromRegion:MTLRegionMake2D(0,0,1080,1920) mipmapLevel:0];
   if(fwrite(bytes.data(),1,bytes.size(),stdout)!=bytes.size())exit(6);
  };
  for(int f=0;f<(cover?1:3540);f++)@autoreleasepool{
   int j=f%3;flush(j); t=cover?3.18:f/60.f;runs.clear();verts.clear();if(cover)poster();else draw();
   if(!cover&&f%300==0)fprintf(stderr,"Rendering %d / 3540 frames\n",f);
   auto cmd=[queueGPU commandBuffer];pending[j]=cmd;
   auto pass=[&](id<MTLTexture> tex){
     auto d=[MTLRenderPassDescriptor renderPassDescriptor];auto c=d.colorAttachments[0];
     c.texture=tex;c.loadAction=MTLLoadActionClear;c.storeAction=MTLStoreActionStore;
     c.clearColor=MTLClearColorMake(.02,.045,.097,1);
     return [cmd renderCommandEncoderWithDescriptor:d];
   };
   auto e=pass(canvas);
   [e setRenderPipelineState:scene];
   auto buf=[dev newBufferWithBytes:verts.data() length:verts.size()*sizeof(Vertex) options:MTLResourceStorageModeShared];
   [e setVertexBuffer:buf offset:0 atIndex:0];[e setFragmentBytes:&t length:4 atIndex:0];
   for(auto &r:runs){
    [e setFragmentTexture:r.pic->tex atIndex:0];
    [e drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:r.start vertexCount:r.len];
   }
   [e endEncoding];auto b=[cmd blitCommandEncoder];[b generateMipmapsForTexture:canvas];[b endEncoding];
   auto end=pass(dest[j]);[end setRenderPipelineState:finish];
   [end setFragmentTexture:canvas atIndex:0];[end setFragmentTexture:boat atIndex:1];
   F clock[2]={t,H};[end setFragmentBytes:clock length:8 atIndex:0];
   [end drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];[end endEncoding];[cmd commit];
  }
  for(int i=0;i<3;i++)flush(i);
 }
}
