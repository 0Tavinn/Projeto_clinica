// Dados fictícios do modo demonstrativo, baseados nos exemplos do protótipo (Guia Caio v1.1, seção 2).
// Não foram consultados nem gravados no PostgreSQL. IDs profissionais diferem dos user_id de propósito,
// para que um uso trocado de identificador apareça logo na demonstração.

export type MockDentist = {
  id: number
  userId: number
  fullName: string
  croNumber: string
  croState: string
  isActive: boolean
}

export type MockPatient = {
  id: number
  fullName: string
  medicalRecordNumber: string
  isActive: boolean
}

export type MockLink = {
  id: number
  dentistId: number
  patientId: number
  status: 'ACTIVE' | 'REVOKED'
  version: number
}

export type MockDataset = {
  dentists: MockDentist[]
  patients: MockPatient[]
  links: MockLink[]
}

export function createMockDataset(): MockDataset {
  return {
    dentists: [
      { id: 101, userId: 9001, fullName: 'Helena Duarte', croNumber: '12345', croState: 'PE', isActive: true },
      { id: 102, userId: 9002, fullName: 'Rafael Nunes', croNumber: '54321', croState: 'PE', isActive: true },
      { id: 103, userId: 9003, fullName: 'Beatriz Lopes', croNumber: '24680', croState: 'PE', isActive: true },
      { id: 104, userId: 9004, fullName: 'Marcos Alves', croNumber: '67890', croState: 'PE', isActive: false },
    ],
    patients: [
      { id: 201, fullName: 'Ana Costa', medicalRecordNumber: 'PRT-001', isActive: true },
      { id: 202, fullName: 'Bruno Ninho', medicalRecordNumber: 'PRT-002', isActive: false },
      { id: 203, fullName: 'Camila Rocha', medicalRecordNumber: 'PRT-003', isActive: true },
      { id: 204, fullName: 'Diego Martins', medicalRecordNumber: 'PRT-004', isActive: true },
      { id: 205, fullName: 'Elisa Prado', medicalRecordNumber: 'PRT-005', isActive: true },
    ],
    links: [
      // Ana é compartilhada entre Helena e Rafael: revogar um não altera o outro.
      { id: 301, dentistId: 101, patientId: 201, status: 'ACTIVE', version: 1 },
      { id: 302, dentistId: 101, patientId: 202, status: 'ACTIVE', version: 1 },
      { id: 303, dentistId: 102, patientId: 201, status: 'ACTIVE', version: 1 },
      // Marcos (inativo) mantém um vínculo revogável com Bruno (inativo).
      { id: 304, dentistId: 104, patientId: 202, status: 'ACTIVE', version: 1 },
      // Camila tem vínculo revogado com Helena: demonstra a reativação pelo fluxo de vincular.
      { id: 305, dentistId: 101, patientId: 203, status: 'REVOKED', version: 2 },
    ],
  }
}
