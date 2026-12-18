import { COMPANY_SITE_URL_MAX, normalizeCompanySiteUrl } from '@marketplace/shared';
import { Transform } from 'class-transformer';
import { Equals, IsString, MaxLength, MinLength, registerDecorator } from 'class-validator';

function IsCompanySiteUrl() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isCompanySiteUrl',
      target: target.constructor,
      propertyName,
      options: { message: 'websiteInvalid' },
      validator: { validate: (v: unknown) => typeof v === 'string' && normalizeCompanySiteUrl(v) !== null },
    });
}

export class CompanySiteSourceDto {
  @IsString()
  @MaxLength(COMPANY_SITE_URL_MAX)
  @IsCompanySiteUrl()
  websiteUrl!: string;

  // bifa „pozele sunt ale firmei si le puteti copia”: fara ea nu se salveaza nimic
  @Equals(true)
  consent!: true;
}

// aceleasi limite ca titlul unei lucrari din portofoliu
export class CompanySitePhotoAddDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  title!: string;
}
