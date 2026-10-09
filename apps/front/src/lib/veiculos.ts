export const MONTADORAS = [
  'Chevrolet',
  'Fiat',
  'Ford',
  'Honda',
  'Hyundai',
  'Mercedes-Benz',
  'Renault',
  'Toyota',
  'Volkswagen',
] as const;

const MODELOS: Record<string, string[]> = {
  Chevrolet: ['Onix', 'Prisma', 'Cruze', 'S10', 'Tracker', 'Spin', 'Montana'],
  Fiat: ['Uno', 'Palio', 'Argo', 'Mobi', 'Strada', 'Toro', 'Fiorino'],
  Ford: ['Ka', 'Fiesta', 'Focus', 'Ranger', 'EcoSport', 'Territory'],
  Honda: ['Civic', 'Fit', 'City', 'HR-V', 'WR-V'],
  Hyundai: ['HB20', 'Creta', 'Tucson', 'i30'],
  'Mercedes-Benz': ['Sprinter', 'Accelo', 'Atego'],
  Renault: ['Sandero', 'Logan', 'Duster', 'Kwid', 'Oroch', 'Master'],
  Toyota: ['Corolla', 'Hilux', 'Etios', 'Yaris', 'SW4'],
  Volkswagen: ['Gol', 'Voyage', 'Polo', 'Virtus', 'Saveiro', 'Amarok', 'Fox'],
};

export function modelosDaMontadora(montadora: string): string[] {
  return MODELOS[montadora] ?? [];
}
