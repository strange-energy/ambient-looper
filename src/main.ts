import './styles/index.css';
import { AmbientApp } from './ui/app';

const root = document.getElementById('app');
if (root) {
  new AmbientApp(root);
}
