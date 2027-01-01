/*
 * YEH FILE KYA KARTI HAI: Password aur PIN ko surakshit tarike se rakhna aur milana.
 *
 * FUNCTIONS (kaunsa kya karta hai):
 * - class PasswordService: password ki service
 * - hash: password ka bcrypt hash banata hai
 * - compare: password ko saved hash se milata hai
 */

import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';

/** Both Node and the private API Durable Object preserve existing cost-10 hashes. */
@Injectable()
export class PasswordService {
  hash(value: string) {
    return bcrypt.hash(value, 10);
  }

  compare(value: string, hash: string) {
    return bcrypt.compare(value, hash);
  }
}
