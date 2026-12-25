import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// 주소가 어디든(깃허브 페이지의 하위 폴더, 내 컴퓨터) 열리도록 상대 경로로 묶는다.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: { target: 'es2022', chunkSizeWarningLimit: 700 },
})
