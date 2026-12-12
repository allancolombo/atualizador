'use client';
import {createTheme} from '@mui/material/styles';
import {ptBR} from '@mui/material/locale';

export const gp={
  brand50:'#FEF2F2',brand100:'#FEE2E2',brand500:'#F00028',brand600:'#D80024',brand700:'#C00020',brand800:'#A8001C',
  bg:'#F6F7F9',surface:'#FFFFFF',surfaceAlt:'#F1F3F5',border:'#E3E6EA',text:'#1B1F24',textMuted:'#5F6873',textSubtle:'#8A939D',
  success:'#1E8E3E',successBg:'#E8F5EC',warning:'#B26A00',warningBg:'#FFF4E0',error:'#B3261E',errorBg:'#FCEEEE',info:'#1565C0',infoBg:'#E8F0FB',
  testBg:'#F3E8FD',test:'#6A1B9A',
};

const focus={outline:`2px solid ${gp.brand600}`,outlineOffset:2};

export const theme=createTheme({
  palette:{mode:'light',primary:{main:gp.brand600,dark:gp.brand700,light:gp.brand50,contrastText:'#fff'},secondary:{main:gp.textMuted},background:{default:gp.bg,paper:gp.surface},text:{primary:gp.text,secondary:gp.textMuted,disabled:gp.textSubtle},divider:gp.border,error:{main:gp.error},success:{main:gp.success},warning:{main:gp.warning},info:{main:gp.info},action:{hover:gp.surfaceAlt}},
  shape:{borderRadius:8},
  typography:{fontFamily:'Inter,"Segoe UI",Arial,sans-serif',fontSize:14,
    h4:{fontSize:32,lineHeight:'40px',fontWeight:600,fontVariantNumeric:'tabular-nums'},
    h5:{fontSize:22,lineHeight:'28px',fontWeight:600},
    h6:{fontSize:18,lineHeight:'24px',fontWeight:600},
    subtitle2:{fontSize:14,lineHeight:'20px',fontWeight:500},
    body1:{fontSize:14,lineHeight:'20px'},body2:{fontSize:14,lineHeight:'20px'},
    caption:{fontSize:12,lineHeight:'16px'},
    button:{fontWeight:500,textTransform:'none'}},
  components:{
    MuiCssBaseline:{styleOverrides:{body:{backgroundColor:gp.bg,colorScheme:'light'},'code,.mono':{fontFamily:'"JetBrains Mono",Consolas,monospace',fontSize:13}}},
    MuiPaper:{defaultProps:{elevation:0},styleOverrides:{root:{backgroundImage:'none'},outlined:{borderColor:gp.border}}},
    MuiCard:{defaultProps:{variant:'outlined'},styleOverrides:{root:{borderRadius:12}}},
    MuiButton:{defaultProps:{disableElevation:true},styleOverrides:{root:{minHeight:40,borderRadius:8,textTransform:'none','&.Mui-focusVisible':focus},sizeSmall:{minHeight:36}}},
    MuiIconButton:{styleOverrides:{root:{'&.Mui-focusVisible':focus}}},
    MuiTextField:{defaultProps:{size:'small',variant:'outlined'}},
    MuiFormControl:{defaultProps:{size:'small'}},
    MuiInputLabel:{defaultProps:{shrink:true}},
    MuiOutlinedInput:{defaultProps:{notched:true},styleOverrides:{root:{borderRadius:8,backgroundColor:gp.surface}}},
    MuiChip:{styleOverrides:{root:{height:24,borderRadius:999,fontWeight:500}}},
    MuiDialog:{styleOverrides:{paper:{borderRadius:12,boxShadow:'0 20px 45px rgba(27,31,36,.14)'}}},
    MuiDialogTitle:{styleOverrides:{root:{fontSize:18,lineHeight:'24px',fontWeight:600}}},
    MuiMenu:{styleOverrides:{paper:{borderRadius:8,border:`1px solid ${gp.border}`,boxShadow:'0 8px 24px rgba(27,31,36,.12)'}}},
    MuiTab:{styleOverrides:{root:{minHeight:48,textTransform:'none',fontWeight:500}}},
    MuiTooltip:{defaultProps:{arrow:false}},
    MuiAlert:{styleOverrides:{root:{borderRadius:8,borderLeft:'3px solid'},standardInfo:{backgroundColor:gp.infoBg,color:gp.text,borderColor:gp.info},standardSuccess:{backgroundColor:gp.successBg,color:gp.text,borderColor:gp.success},standardWarning:{backgroundColor:gp.warningBg,color:gp.text,borderColor:gp.warning},standardError:{backgroundColor:gp.errorBg,color:gp.text,borderColor:gp.error}}},
  },
},ptBR);
