import { Transform } from 'class-transformer';
import { Matches } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class ConnectRazorpayDto {
  @Transform(trim)
  @Matches(/^rzp_(test|live)_\w{6,40}$/, { message: 'Key ID should start with rzp_live_' })
  keyId: string;

  @Transform(trim)
  @Matches(/^\w{10,80}$/, { message: 'Paste the Key Secret exactly as Razorpay shows it' })
  keySecret: string;
}
