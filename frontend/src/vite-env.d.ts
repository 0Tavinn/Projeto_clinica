/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Base da API de prontuário (lumina_odonto), com /api/v1, usada por Vínculos e Prontuários.
  // Padrão http://localhost:18100/api/v1. Ver src/clinicalApi/README.md.
  readonly VITE_CLINICAL_API_URL?: string
}
