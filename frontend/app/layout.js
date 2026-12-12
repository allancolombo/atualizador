import {AppRouterCacheProvider} from '@mui/material-nextjs/v15-appRouter';
import {CssBaseline,ThemeProvider} from '@mui/material'; import {theme} from './theme'; import {NotifyProvider} from '../lib/gp';
import '@fontsource/inter/400.css'; import '@fontsource/inter/500.css'; import '@fontsource/inter/600.css'; import '@fontsource/jetbrains-mono/400.css'; import './styles.css';
export const metadata={title:'Atualização · GooPedir',description:'Distribuição e controle de atualizações',icons:{icon:'/brand/favicon.ico'}};
export default function Layout({children}){return <html lang="pt-BR"><body><AppRouterCacheProvider><ThemeProvider theme={theme}><CssBaseline/><NotifyProvider>{children}</NotifyProvider></ThemeProvider></AppRouterCacheProvider></body></html>}
