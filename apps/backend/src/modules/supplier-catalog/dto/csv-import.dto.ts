import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

// D-OR-10: fisierul CSV vine ca text in JSON (limita globala a corpului: 1 MB, ~5.000 de randuri).
// XLSX nu e citit in OR-3 (fara biblioteca noua): se exporta din Excel ca CSV.
export class CsvImportDto {
  @IsString()
  @MinLength(1)
  @MaxLength(950_000)
  csv: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  fileName?: string;
}
