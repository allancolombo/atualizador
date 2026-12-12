'use client';
import {createContext,useCallback,useContext,useEffect,useState} from 'react';
import {Alert,Badge,Box,Button,Chip,CircularProgress,Dialog,DialogActions,DialogContent,DialogTitle,Divider,Drawer,IconButton,List,ListItemButton,ListItemIcon,ListItemText,Snackbar,TextField,Tooltip,Typography,useMediaQuery} from '@mui/material';
import {MenuOutlined as MenuIcon} from '@mui/icons-material';
import {gp} from '../app/theme';

const TZ='America/Sao_Paulo';
const toDate=v=>v instanceof Date?v:new Date(String(v).includes('T')?v:String(v).replace(' ','T')+'Z');
const two=n=>String(n).padStart(2,'0');
function parts(date){const p=Object.fromEntries(new Intl.DateTimeFormat('pt-BR',{timeZone:TZ,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(date).map(x=>[x.type,x.value]));return p}
export function fmtDateTime(v){if(!v)return '—';const d=toDate(v);if(isNaN(d))return '—';const p=parts(d);return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`}
export function fmtDay(v){if(!v)return '—';const d=new Date(String(v).length===10?`${v}T12:00:00`:v);if(isNaN(d))return '—';const p=parts(d);return `${p.day}/${p.month}/${p.year}`}
export function fmtRelative(v){if(!v)return '—';const d=toDate(v),diff=(Date.now()-d.getTime())/60000;if(isNaN(diff))return '—';if(diff<1)return 'agora';if(diff<60)return `há ${Math.floor(diff)} min`;const p=parts(d),today=parts(new Date()),yesterday=parts(new Date(Date.now()-86400000));if(p.day===today.day&&p.month===today.month&&p.year===today.year)return `hoje às ${p.hour}:${p.minute}`;if(p.day===yesterday.day&&p.month===yesterday.month&&p.year===yesterday.year)return `ontem às ${p.hour}:${p.minute}`;if(diff<7*1440)return `há ${Math.floor(diff/1440)} dias`;return fmtDateTime(d)}
export function fmtDoc(v){const n=String(v||'').replace(/\D/g,'');if(n.length===14)return n.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5');if(n.length===11)return n.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/,'$1.$2.$3-$4');return v||'—'}
export const fmtNumber=v=>Number(v||0).toLocaleString('pt-BR');

export const channelLabel={production:'Produção',beta:'Beta',test:'Teste'};
export const channelColors={production:{bg:gp.successBg,fg:gp.success},beta:{bg:gp.infoBg,fg:gp.info},test:{bg:gp.testBg,fg:gp.test}};
export function ChannelChip({channel,...props}){const c=channelColors[channel];return <Chip size="small" {...props} label={channelLabel[channel]||channel} sx={{bgcolor:c?.bg,color:c?.fg,...props.sx}}/>}
export const toneChip={success:{bgcolor:gp.successBg,color:gp.success},error:{bgcolor:gp.errorBg,color:gp.error},warning:{bgcolor:gp.warningBg,color:gp.warning},info:{bgcolor:gp.infoBg,color:gp.info},default:{bgcolor:gp.surfaceAlt,color:gp.textMuted}};
export function StatusChip({tone='default',...props}){return <Chip size="small" {...props} sx={{...toneChip[tone],...props.sx}}/>}

const NotifyContext=createContext(()=>{});
const durations={success:3000,info:4000,warning:6000,error:null};
export function NotifyProvider({children}){
  const[item,setItem]=useState(null),mobile=useMediaQuery('(max-width:599px)');
  const notify=useCallback((text,tone='success',options={})=>setItem({text,tone,key:Date.now(),...options}),[]);
  const close=(_,reason)=>{if(reason!=='clickaway')setItem(null)};
  return <NotifyContext.Provider value={notify}>{children}<Snackbar key={item?.key} open={!!item} autoHideDuration={item?(item.undo?6000:durations[item.tone]):null} onClose={close} anchorOrigin={{vertical:'bottom',horizontal:mobile?'center':'right'}}>{item?<Alert variant="filled" severity={item.tone} onClose={close} sx={{bgcolor:gp.text,color:'#fff',borderLeft:0,alignItems:'center','& .MuiAlert-icon':{color:item.tone==='error'?'#FFB4AB':item.tone==='success'?'#8BD9A0':'#fff'}}} action={item.action||item.undo?<><Button color="inherit" size="small" onClick={()=>{setItem(null);(item.onAction||item.undo)?.()}}>{item.action||'Desfazer'}</Button><IconButton size="small" color="inherit" aria-label="Fechar" onClick={()=>setItem(null)}>×</IconButton></>:undefined}>{item.text}</Alert>:<span/>}</Snackbar></NotifyContext.Provider>;
}
export const useNotify=()=>useContext(NotifyContext);

export function ConfirmDialog({value,close}){
  const[busy,setBusy]=useState(false),[typed,setTyped]=useState(''),[error,setError]=useState('');
  useEffect(()=>{setTyped('');setError('');setBusy(false)},[value]);
  const danger=value?.danger||value?.tone==='danger';
  async function yes(){setBusy(true);setError('');try{await value.onYes?.();close()}catch(e){setError(e.message||'Não foi possível concluir a ação')}finally{setBusy(false)}}
  const blocked=value?.allowYes===false||(value?.typeToConfirm&&typed!==value.typeToConfirm);
  return <Dialog open={!!value} onClose={(_,reason)=>{if(danger&&reason==='backdropClick')return;close()}} fullWidth PaperProps={{sx:{maxWidth:440}}}>
    <DialogTitle>{value?.title}</DialogTitle>
    <DialogContent>
      {error&&<Alert severity="error" sx={{mb:2}}>{error}</Alert>}
      <Typography color="text.secondary" sx={{whiteSpace:'pre-wrap'}}>{value?.message}</Typography>
      {value?.typeToConfirm&&<TextField fullWidth sx={{mt:2}} label={`Digite "${value.typeToConfirm}" para confirmar`} value={typed} onChange={e=>setTyped(e.target.value)}/>}
    </DialogContent>
    <DialogActions sx={{px:3,pb:2}}>
      <Button variant="outlined" color="inherit" onClick={close} autoFocus={danger}>{value?.allowYes===false?'Fechar':'Cancelar'}</Button>
      {value?.allowYes!==false&&<Button variant="contained" color={danger?'error':'primary'} disabled={blocked||busy} onClick={yes} startIcon={busy?<CircularProgress size={18} color="inherit"/>:null}>{value?.confirmText||'Confirmar'}</Button>}
    </DialogActions>
  </Dialog>;
}

export function Brand({size=28,text=16,appName='Atualização',compact=false}){
  return <Box sx={{display:'flex',alignItems:'center',gap:1.25,minWidth:0}}>
    <Box component="img" src="/brand/goopedir-simbolo.png" alt="" aria-hidden="true" sx={{width:size,height:size,borderRadius:size*.22/8,flex:'none'}}/>
    {!compact&&<><Box component="img" src="/brand/goopedir-logotipo.png" alt="goopedir" sx={{height:text*1.05,width:'auto',display:'block'}}/>
    <Box sx={{width:'1px',height:size*.72,bgcolor:gp.border,mx:.5}}/>
    <Typography sx={{fontSize:text,fontWeight:500,color:gp.textMuted,whiteSpace:'nowrap'}}>{appName}</Typography></>}
  </Box>;
}

const COLLAPSED_KEY='gp.sidenav.collapsed';
function readCollapsed(){try{return localStorage.getItem(COLLAPSED_KEY)==='1'}catch{return false}}
function saveCollapsed(v){try{localStorage.setItem(COLLAPSED_KEY,v?'1':'0')}catch{}}

function NavItem({item,active,collapsed,onSelect}){
  const Icon=item.icon;
  const button=<ListItemButton selected={active} onClick={()=>onSelect(item)} aria-label={collapsed?item.label:undefined} sx={{minHeight:44,borderRadius:2,mx:1,mb:.25,px:collapsed?0:1.5,justifyContent:collapsed?'center':'flex-start',color:gp.text,'&:hover':{bgcolor:gp.surfaceAlt},'&.Mui-selected,&.Mui-selected:hover':{bgcolor:gp.brand50,color:gp.brand700},'&.Mui-focusVisible':{outline:`2px solid ${gp.brand600}`,outlineOffset:2}}}>
    <ListItemIcon sx={{minWidth:collapsed?0:36,color:'inherit',justifyContent:'center'}}>
      <Badge color="error" variant={collapsed?'dot':'standard'} badgeContent={collapsed?(item.badge?1:0):0} invisible={!collapsed||!item.badge}><Icon sx={{fontSize:20}}/></Badge>
    </ListItemIcon>
    {!collapsed&&<ListItemText primary={item.label} primaryTypographyProps={{fontSize:14,fontWeight:500,noWrap:true}}/>}
    {!collapsed&&item.badge?<Chip size="small" label={item.badge>9?'9+':item.badge} sx={{height:20,bgcolor:gp.errorBg,color:gp.error}}/>:null}
  </ListItemButton>;
  return collapsed?<Tooltip title={item.label} placement="right">{button}</Tooltip>:button;
}

function NavList({menu,active,collapsed,onSelect}){
  const main=menu.filter(x=>!x.footer),footer=menu.filter(x=>x.footer);
  const render=list=>list.map((item,i)=>item.group
    ?(collapsed?<Divider key={`g${i}`} sx={{my:1,mx:2}}/>:<Box key={`g${i}`} sx={{px:3,pt:2,pb:.75}}><Typography variant="caption" sx={{color:gp.textSubtle,textTransform:'uppercase',letterSpacing:'.04em',fontWeight:500}}>{item.group}</Typography></Box>)
    :<NavItem key={item.key} item={item} active={active===item.key} collapsed={collapsed} onSelect={onSelect}/>);
  return <Box sx={{display:'flex',flexDirection:'column',height:'100%',py:1}}>
    <List disablePadding sx={{flex:1,overflowY:'auto'}}>{render(main)}</List>
    {footer.length>0&&<><Divider sx={{my:1}}/><List disablePadding>{render(footer)}</List></>}
  </Box>;
}

export function GpShell({appName='Atualização',menu,active,onSelect,actions,children}){
  const desktop=useMediaQuery('(min-width:1024px)',{noSsr:true});
  const[collapsed,setCollapsed]=useState(false),[mobileOpen,setMobileOpen]=useState(false);
  useEffect(()=>setCollapsed(readCollapsed()),[]);
  const width=collapsed?72:256;
  function toggle(){if(desktop){const next=!collapsed;setCollapsed(next);saveCollapsed(next)}else setMobileOpen(true)}
  function select(item){setMobileOpen(false);onSelect(item)}
  return <Box sx={{minHeight:'100vh',bgcolor:gp.bg}}>
    <Box component="header" sx={{position:'sticky',top:0,zIndex:1200,height:56,display:'flex',alignItems:'center',gap:1,px:1.5,bgcolor:gp.surface,borderBottom:`1px solid ${gp.border}`}}>
      <Tooltip title={desktop?(collapsed?'Expandir menu':'Recolher menu'):'Abrir menu'}><IconButton onClick={toggle} aria-label={desktop?(collapsed?'Expandir menu':'Recolher menu'):'Abrir menu'}><MenuIcon/></IconButton></Tooltip>
      <Brand appName={appName}/>
      <Box sx={{flex:1}}/>
      {actions}
    </Box>
    {desktop
      ?<Box component="nav" aria-label="Menu principal" sx={{position:'fixed',top:56,bottom:0,left:0,width,bgcolor:gp.surface,borderRight:`1px solid ${gp.border}`,transition:'width .2s',overflowX:'hidden',zIndex:1100}}><NavList menu={menu} active={active} collapsed={collapsed} onSelect={select}/></Box>
      :<Drawer open={mobileOpen} onClose={()=>setMobileOpen(false)} PaperProps={{sx:{width:280}}}><Box sx={{height:56,display:'flex',alignItems:'center',px:2,borderBottom:`1px solid ${gp.border}`}}><Brand appName={appName}/></Box><NavList menu={menu} active={active} collapsed={false} onSelect={select}/></Drawer>}
    <Box component="main" sx={{ml:desktop?`${width}px`:0,transition:'margin .2s',p:{xs:2,sm:3}}}>
      <Box sx={{maxWidth:1440,mx:'auto'}}>{children}</Box>
    </Box>
  </Box>;
}

export function PageHeader({title,subtitle,actions}){
  return <Box sx={{display:'flex',alignItems:{xs:'flex-start',sm:'center'},flexDirection:{xs:'column',sm:'row'},gap:2,mb:3}}>
    <Box sx={{flex:1,minWidth:0}}><Typography variant="h5" component="h1">{title}</Typography>{subtitle&&<Typography color="text.secondary" sx={{mt:.5}}>{subtitle}</Typography>}</Box>
    {actions&&<Box sx={{display:'flex',gap:1,flexWrap:'wrap'}}>{actions}</Box>}
  </Box>;
}

export function EmptyState({icon:Icon,title,text,action}){
  return <Box sx={{textAlign:'center',py:6,px:2,color:gp.textMuted}}>
    {Icon&&<Icon sx={{fontSize:40,color:gp.textSubtle,mb:1}} aria-hidden="true"/>}
    <Typography sx={{fontWeight:600,color:gp.text}}>{title}</Typography>
    {text&&<Typography sx={{mt:.5}}>{text}</Typography>}
    {action&&<Box sx={{mt:2}}>{action}</Box>}
  </Box>;
}
