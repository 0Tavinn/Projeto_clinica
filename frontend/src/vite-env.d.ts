/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Modo do painel de vínculos: "mock" (demonstrativo) ou "api". Ver src/features/access-links/README.md.
  readonly VITE_ACCESS_LINKS_MODE?: 'mock' | 'api'
  // Base da API de prontuário (lumina_odonto), com /api/v1, usada por Vínculos e Prontuários.
  // Padrão http://localhost:18100/api/v1. Ver src/clinicalApi/README.md.
  readonly VITE_CLINICAL_API_URL?: string
}
