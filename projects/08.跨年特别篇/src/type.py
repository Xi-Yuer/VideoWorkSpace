"""Original typography, paper materials and hand drawn ornaments for Metal."""
import glob,math
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont,ImageFilter
import numpy as np
from scipy import ndimage as nd
rng=np.random.default_rng(2027)
out=Path('local/tex');out.mkdir(exist_ok=True,parents=True)
def font(name,size,i=0):
    p=(glob.glob('/System/Library/AssetsV2/com_apple_MobileAsset_Font*/*/AssetData/'+name+'.ttc')+glob.glob('/System/Library/Fonts/Supplemental/'+name+'.ttc'))[0]
    return ImageFont.truetype(p,size,index=i)
def put(name,im):im.save(out/(name+'.png'))
def noise(h,w,n):
    return np.asarray(Image.fromarray(rng.standard_normal((h//n+2,w//n+2)).astype('f')).resize((w,h),Image.Resampling.BICUBIC))
def goldmask(m):
    a=np.asarray(m)
    h,w=a.shape
    y,x=np.mgrid[0:h,0:w]
    d=nd.distance_transform_edt(a>124)
    v,u=np.gradient(nd.gaussian_filter(np.minimum(1,d/4),.9))
    br=.58+.19*np.sin(7.4*y/h+1.9*x/w)+.13*np.cos(y/h*14-.003*x)+.056*noise(h,w,19)+.05*noise(h,w,3)+.05*noise(h,w,1)+v*2.4+u*1.25
    rgb=np.stack([191+106*br,108+154*br,36+99*br+175*np.maximum(br-.65,0),a],2)
    return Image.fromarray(rgb.clip(0,255).astype('uint8'))
def title(key,s,f='Songti',n=144,idx=1,tracking=0,foil=False):
    ft=font(f,n,idx)
    m=Image.new('L',((n+tracking+10)*len(s)+n*2,n*3))
    pen=ImageDraw.Draw(m)
    x=n//2
    for ch in s:
        pen.text((x,n*1.5),ch,255,ft,anchor='lm',stroke_width=int(n>90 and not foil))
        x+=ft.getlength(ch)+tracking
    m=m.crop(m.getbbox())
    if foil:im=goldmask(m)
    else:
        im=Image.new('RGBA',m.size,'white');im.putalpha(m)
    put(key,im)
for i,ch in enumerate('日月明海上生月天涯共此时年见天'):
    title('c%d'%i,ch,'Kaiti' if i<3 else 'Xingkai',610 if i<3 else 370,5 if i<3 else 0,foil=True)
for i,ch in enumerate('明年见天'):
    title('e%d'%i,ch,'Xingkai',530,0,foil=True)
for i in range(10):
    title('n%d'%i,str(i),'Baskerville',535,0,foil=True)
    if i in [6,7]:
        m=np.asarray(Image.open(out/f'n{i}.png'))[:,:,3]
        j,k=np.where(m>200)
        sel=rng.choice(len(j),7000,replace=False)
        np.column_stack((k[sel]/m.shape[1]-.5,j[sel]/m.shape[0]-.5)).astype('f').tofile(f'local/p{i}')
title('plus','＋','Songti',236,6)
title('year','2026','Baskerville',325,0,18,True)
title('q','最后一道','Xingkai',270,0,10,True)
title('title','语文题','Xingkai',286,0,10,True)
title('pinyin','míng','Baskerville',160,2,9)
title('wish','新年快乐','Xingkai',255,0,15,True)
title('thanks','谢谢你','Xingkai',260,0,20,True)
title('blessing','所遇皆暖　所行皆坦','Songti',122,1,19,True)
labels=['小山芝士','跨年特别篇','准备好了吗？','拆字识字','合起来念什么？','日月为明','诗词飞花令','唐 · 张九龄《望月怀远》','我们明明没见过面','却一起读了这么多字','有的字，提起笔来，又忘了','有的诗，读着读着，就记住了','陪小山芝士走过这一年','最后一次倒计时','一起吧！','都说，明年见','可今天的明年','就是明天','我们继续认字、读诗','小山芝士 敬上','下一句呢？','这一年','写给屏幕前的你','日 ＋ 月 ＝ ？','单字认读','拆字识字','看图猜成语','提笔忘字','诗词飞花令','看图猜诗词','最后一道语文题']
for i,s in enumerate(labels):title(f'l{i}',s,'Songti',105,1,10 if len(s)>8 else 17)
# Hand cut seal and double rules.
im=Image.new('RGBA',(252,252))
p=ImageDraw.Draw(im)
p.rounded_rectangle((3,3,248,248),radius=22,fill='#c72d1e')
p.rounded_rectangle((14,14,237,237),radius=17,outline='#ffdfaa',width=5)
for i,ch in enumerate('小山芝士'):p.text((177-102*(i//2),74+102*(i%2)),ch,'#ffebc5',font('Kaiti',100,5),anchor='mm')
for i in range(1600):
 x,y=rng.integers(0,252,2);p.ellipse((x,y,x+1,y+1),fill=(0,0,0,0))
put('seal',im)
for i in range(2):
    w,h=720,980
    grain=noise(h,w,1)*6+noise(h,w,12)*3+noise(h,w,96)*6
    base=([247,216,161] if i==0 else [246,222,178])
    im=Image.fromarray(np.clip(np.array(base)+grain[:,:,None],0,255).astype('uint8'))
    p=ImageDraw.Draw(im)
    for j in [37,45]:p.rectangle((j,j,w-j,h-j),outline='#995b31',width=3 if j==37 else 2)
    for j in range(10):
        x=76+j*63
        p.line((x,70,x,h-70),fill='#bc9464',width=2)
    cols=['天地玄黄宇宙洪荒','日月盈昃辰宿列张','寒来暑往秋收冬藏','闰余成岁律吕调阳','云腾致雨露结为霜','金生丽水玉出昆冈','剑号巨阙珠称夜光','果珍李柰菜重芥姜','海咸河淡鳞潜羽翔']
    if i==0:
        cols=['龙师火帝鸟官人皇','始制文字乃服衣裳','推位让国有虞陶唐','吊民伐罪周发殷汤','坐朝问道垂拱平章','爱育黎首臣伏戎羌','遐迩一体率宾归王','鸣凤在竹白驹食场','化被草木赖及万方']
    ft=font('Kaiti',46,3)
    for j,col in enumerate(cols):
        for k,ch in enumerate(col):
            p.text((611-j*63,133+k*98),ch,'#593a25',ft,anchor='mm')
    p.rectangle((81,868,125,914),fill='#ae3a25')
    put('page'+str(i),im)
# Moon with clouds of pale stone.
w=768
y,x=np.mgrid[-1:1:complex(w),-1:1:complex(w)]
r=np.sqrt(x*x+y*y)
s=noise(w,w,125)*.4+noise(w,w,52)*.28+noise(w,w,21)*.19+noise(w,w,6)*.12+noise(w,w,1)*.08
b=np.clip(.65+.31*s-.12*y+.34*r*r,0,1)
put('moon',Image.fromarray(np.stack([245+10*b,165+81*b,67+142*b,(1-r)*80000],2).clip(0,255).astype('uint8')))
# Silk lantern seen from the front, with crimson ribs, gold caps and loose threads.
im=Image.new('RGBA',(360,586));p=ImageDraw.Draw(im)
p.line((180,0,180,125),fill='#edd298',width=4)
for j in range(151,0,-1):
 q=j/151
 p.ellipse((180-j,220-j*.79,180+j,220+j*.79),fill=(255-int(93*q**5),int(220-170*q),int(90-79*q)))
for a in range(-5,6):
 p.line([(180+147*math.sin(a*.283)*math.sin(u*.031416),220+116*math.cos(u*.031416)) for u in range(101)],fill='#bd4d1c',width=2)
for cy in [108,330]:
 p.rounded_rectangle((122,cy-13,238,cy+13),5,fill='#68371c',outline='#ffd973',width=4)
 p.line((130,cy,230,cy),fill='#d3953e',width=4)
p.line((180,340,180,400),fill='#ffc365',width=4)
for j in range(38):
 p.line((180,400,159+j,540+rng.integers(-8,9)),fill=['#ff6933','#b32818','#e94415'][j%3],width=3)
for k in [360,382,400]:p.ellipse((169,k-10,191,k+10),fill='#ef992b')
put('lantern',im)
