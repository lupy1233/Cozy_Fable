import { IsUUID } from 'class-validator';

export class PurchaseCreditsDto {
  @IsUUID()
  creditPackageId: string;
}

// D-OR-41
export class PurchaseAiMessagesDto {
  @IsUUID()
  aiMessagePackageId: string;
}

export class PurchaseSubscriptionDto {
  @IsUUID()
  planId: string;
}

