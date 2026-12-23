"""Vẽ ERD vật lý 9 bảng lõi (Hình 3.9), khung 657 × 411 pt; tên cột, kiểu và khóa đọc từ ERD_GopMam.drawio.

usage (chạy trong thư mục này): python ve_erd_loi.py <thư mục ra> && python chup_so_do.py <thư mục ra> ERD_BangLoi
"""
import sys,re,html
sys.path.insert(0,'.'); sys.stdout.reconfigure(encoding='utf-8')
import xml.etree.ElementTree as E
from khung_so_do_ngang import Ve,rong
# cot that tu file ERD goc
G={}
for c in E.parse('../02_TaiLieuThietKe/01_ERD/ERD_GopMam.drawio').getroot().iter('mxCell'):
    p=[x.strip() for x in re.sub('<[^>]+>','|',html.unescape(c.get('value') or '')).split('|') if x.strip()]
    if c.get('vertex')=='1' and len(p)>3 and p[1].startswith('PK'):
        k,d,i='',{},1
        while i<len(p):
            if re.fullmatch(r'(PK|FK|UQ)(,\s*(FK|UQ))*',p[i]): k=p[i]; i+=1; continue
            t=p[i+1].split(); d[p[i]]=(k,t[0],'NN' in t); k=''; i+=2
        G[p[0]]=d
v=Ve('ERD_BangLoi','ERD vật lý – 9 bảng lõi của luồng gây quỹ (MySQL 8.4)')
WB,HD,R=185,16,13.4
XX=[25,246,467]; O1,O2,O3=27,153.5,300
T={}
def bang(t,x,y,cot):
    d=G[t]; h=HD+len(cot)*R+3
    v._v(v.c_khoi,t,x,y,WB,h,'fillColor=#FFFFFF;strokeColor=#2F5D8C;')
    v._v(v.c_khoi,t+'_dau',x,y,WB,HD,'fillColor=#2F5D8C;strokeColor=#2F5D8C;align=center;verticalAlign=middle;fontStyle=1;'.replace('align','align'),f'<font color="#FFFFFF">{t}</font>')
    kw=36
    v._v(v.c_khoi,t+'_vach',x+kw,y+HD,0.01,h-HD,'fillColor=none;strokeColor=#B8C7D9;')
    for i,c in enumerate(cot):
        k,ty,nn=d[c]; yy=y+HD+1.5+i*R; k=k.replace(',',', ').replace(', ',',')
        if k=='PK' or 'PK' in k:
            v._v(v.c_khoi,f'{t}_nen{i}',x+.4,yy-1.1,WB-.8,R+.4,'fillColor=#E3ECF6;strokeColor=none;')
            v._v(v.c_khoi,t+'_vachpk',x+kw,y+HD,0.01,R+1,'fillColor=none;strokeColor=#B8C7D9;')
        nm=f'<b><u>{c}</u></b>' if 'PK' in k else f'<i>{c}</i>' if 'FK' in k else c
        for a,(xx,w,al,s) in enumerate(((x+1,kw-2,'center',k and f'<b>{k}</b>'),(x+kw+3,100,'left',nm),(x+WB-73,70,'right',ty))):
            if s: v._v(v.c_khoi,f'{t}_{i}_{a}',xx,yy,w,R,f'text;align={al};verticalAlign=middle;',s)
        if kw+3+rong(c,11,'PK' in k,'FK' in k)+4+rong(ty)+3>WB: v.loi.append(f'{t}.{c} chật')
        if rong(k,11,1)>kw-1: v.loi.append(f'{t}.{c} khóa chật {k}')
    v.khoi[t]=(x,y,WB,h); T[t]=(cot,y)
bang('organizations',XX[0],O1,['id','representative_id','reviewed_by','name','org_type','status'])
bang('users',XX[1],O1,['id','name','email','role','status','creator_verified_at'])
bang('refund_requests',XX[2],O1,['id','user_id','reviewed_by','donation_id','reason','status'])
bang('campaign_disbursements',XX[0],O2,['id','campaign_id','disbursed_by','amount','transfer_reference','disbursed_at'])
bang('campaigns',XX[1],O2,['id','owner_id','organization_id','title','goal_amount','end_date','status'])
bang('donations',XX[2],O2,['id','user_id','campaign_id','reward_tier_id','amount','status','idempotency_key'])
bang('milestones',XX[0],O3,['id','campaign_id','title','target_date','budget'])
bang('milestone_updates',XX[1],O3,['id','milestone_id','content','image_url','expense_amount'])
bang('reward_tiers',XX[2],O3,['id','campaign_id','title','min_amount','quantity_limit'])
def Y(t,c): cot,y=T[t]; return y+HD+1.5+(cot.index(c)+.5)*R
def P(t,s,y): k=v.khoi[t]; return f'{t}:{s}{(y-k[1])/k[3]}'
def Px(t,s,x): k=v.khoi[t]; return f'{t}:{s}{(x-k[0])/k[2]}'
dem=0
def r(con,cot,cong,cha,cong2,qua=()):
    """con (ben nhieu) -> cha"""
    global dem
    k,ty,nn=G[con][cot]; assert 'FK' in k
    s='ERzeroToOne' if 'UQ' in k or k.startswith('PK') else 'ERzeroToMany'; e='ERmandOne' if nn else 'ERzeroToOne'
    v.noi(cong,cong2,qua); v.c_duong[-1]=v.c_duong[-1].replace('endArrow=block;endFill=1;endSize=4;',f'startArrow={s};endArrow={e};startSize=6;endSize=6;startFill=0;endFill=0;'); dem+=1
L,M,N=XX; W2=WB
for c in('representative_id','reviewed_by'): r('organizations',c,P('organizations','r',Y('organizations',c)),'users',P('users','l',Y('organizations',c)))
for c in('user_id','reviewed_by'): r('refund_requests',c,P('refund_requests','l',Y('refund_requests',c)),'users',P('users','r',Y('refund_requests',c)))
r('campaigns','owner_id',Px('campaigns','t',M+92.5),'users',Px('users','b',M+92.5))
r('refund_requests','donation_id',Px('refund_requests','b',N+92.5),'donations',Px('donations','t',N+92.5))
r('donations','campaign_id',P('donations','l',Y('donations','campaign_id')),'campaigns',P('campaigns','r',Y('donations','campaign_id')))
c2=M+W2+17; g1=O2-20
r('donations','user_id',P('donations','l',Y('donations','user_id')),'users',Px('users','b',M+155),[(c2,None),(c2,g1+3),(M+155,g1+3)])
r('campaign_disbursements','campaign_id',P('campaign_disbursements','r',Y('campaign_disbursements','campaign_id')),'campaigns',P('campaigns','l',Y('campaign_disbursements','campaign_id')))
r('campaign_disbursements','disbursed_by',Px('campaign_disbursements','t',L+140),'users',Px('users','b',M+30),[(L+140,g1+3),(M+30,g1+3)])
c1=L+W2+16; db=v.khoi['campaign_disbursements']; gb=db[1]+db[3]+7
r('campaigns','organization_id',P('campaigns','l',Y('campaigns','organization_id')),'organizations',P('organizations','l',Y('organizations','name')),[(c1,None),(c1,gb),(8,gb),(8,Y('organizations','name'))])
cb=v.khoi['campaigns']; g2=O3-21
r('milestones','campaign_id',Px('milestones','t',L+140),'campaigns',Px('campaigns','b',M+30),[(L+140,g2+3),(M+30,g2+3)])
r('reward_tiers','campaign_id',P('reward_tiers','l',Y('reward_tiers','campaign_id')),'campaigns',Px('campaigns','b',M+155),[(c2,None),(c2,g2+3),(M+155,g2+3)])
r('donations','reward_tier_id',Px('donations','b',N+92.5),'reward_tiers',Px('reward_tiers','t',N+92.5))
r('milestone_updates','milestone_id',P('milestone_updates','l',Y('milestone_updates','milestone_id')),'milestones',P('milestones','r',Y('milestone_updates','milestone_id')))
x=25
for t,a in [('đúng một','ERmandOne'),('không hoặc một','ERzeroToOne'),('không hoặc nhiều','ERzeroToMany')]:
    v.noi((x,398),(x+26,398),mui='none'); v.c_duong[-1]=v.c_duong[-1].replace('endArrow=none;',f'endArrow={a};endSize=6;endFill=0;'); v.chu(x+31,391.5,t,w=120,nen=False); x+=44+rong(t)
v.chu(652,391.5,'<b>PK</b> khóa chính, <b>FK</b> khóa ngoại, <b>UQ</b> duy nhất','right',w=400,nen=False)
v.kiem(); v.xuat(sys.argv[1]); print(v.loi,'chéo',getattr(v,'cheo',[]))
co=[(t,c) for t in T for c,(k,_,_) in G[t].items() if 'FK' in k]; print('FK trong 9 bảng',len(co),'vẽ',dem,'| cột FK thiếu:',[x for x in co if x[1] not in T[x[0]][0]])
