'use client';
import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {Box,Button,Divider,ListItemIcon,ListItemText,Menu,MenuItem,Typography} from '@mui/material';
import {AccountCircleOutlined as AccountCircleIcon,ErrorOutlineOutlined as ErrorIcon,ExtensionOutlined as ExtensionIcon,FolderOutlined as FolderIcon,GroupOutlined as GroupIcon,Inventory2Outlined as InventoryIcon,KeyOutlined as KeyIcon,LogoutOutlined as LogoutIcon,PeopleOutlined as PeopleIcon,ReceiptLongOutlined as ReceiptLongIcon,RocketLaunchOutlined as ReleaseIcon} from '@mui/icons-material';
import {gp} from '../theme';
export function menuFor(admin){return [
  {key:'clients',label:'Clientes',icon:GroupIcon},
  {key:'releases',label:'Versões',icon:ReleaseIcon},
  {key:'errors',label:'Erros',icon:ErrorIcon},
  {key:'modules',label:'Módulos',icon:ExtensionIcon},
  {group:'Administração'},
  {key:'documents',label:'Documentos',icon:FolderIcon,route:'/dashboard/documents/'},
  {key:'products',label:'Produtos',icon:InventoryIcon},
  ...(admin?[{key:'users',label:'Usuários',icon:PeopleIcon}]:[]),
  {key:'logs',label:'Logs',icon:ReceiptLongIcon},
];}
export function UserMenu({me,onToken}){const router=useRouter(),[anchor,setAnchor]=useState(null);return <><Button color="inherit" onClick={e=>setAnchor(e.currentTarget)} startIcon={<AccountCircleIcon/>} sx={{textAlign:'left',color:gp.text,ml:.5}}><Box sx={{display:{xs:'none',sm:'block'}}}><Typography variant="body2" fontWeight={500} lineHeight={1.2}>{me?.name}</Typography><Typography variant="caption" color="text.secondary">{me?.role==='admin'?'Administrador':'Operador'}</Typography></Box></Button><Menu anchorEl={anchor} open={!!anchor} onClose={()=>setAnchor(null)} anchorOrigin={{vertical:'bottom',horizontal:'right'}} transformOrigin={{vertical:'top',horizontal:'right'}}>{onToken&&<MenuItem onClick={()=>{setAnchor(null);onToken()}}><ListItemIcon><KeyIcon fontSize="small"/></ListItemIcon><ListItemText>Token CI/CD</ListItemText></MenuItem>}{onToken&&<Divider/>}<MenuItem onClick={()=>{localStorage.removeItem('token');localStorage.removeItem('user');localStorage.removeItem('allowedChannels');router.push('/')}}><ListItemIcon><LogoutIcon fontSize="small"/></ListItemIcon><ListItemText>Sair</ListItemText></MenuItem></Menu></>}

