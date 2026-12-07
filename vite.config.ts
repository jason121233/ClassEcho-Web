import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base 用相对路径：GitHub Pages 子目录、自定义域名、本地静态服务器都能直接跑，
// 配合 hash 路由不需要服务端 rewrite。
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 5173,
  },
});
