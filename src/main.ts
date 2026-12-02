import './styles.css';
import { mountApp } from './app-shell';

const app = document.getElementById('app');
if (!app) throw new Error('找不到 #app 挂载节点');
mountApp(app);
