import axios, { AxiosInstance, AxiosError } from 'axios';

// Types based on Pier Two OpenAPI spec
export interface Message {
  epoch: string;
  validator_index: string;
}

export interface ValidatorExitMessage {
  message: Message;
  signature: string;
}

export interface ValidatorExitMessageResponse {
  pubkey: string;
  exitMessage: ValidatorExitMessage;
}

export interface BeaconNodeVoluntaryExitResponse {
  code: number;
  message: string;
}

export interface BulkWithdrawError {
  pubkey: string;
  message: string;
}

export interface ApiResponse<T> {
  data: T;
  message?: string;
}

export interface Pier2ClientConfig {
  apiKey: string;
  baseUrl?: string;
}

export class Pier2Client {
  private client: AxiosInstance;
  private apiKey: string;

  constructor(config: Pier2ClientConfig) {
    this.apiKey = config.apiKey;
    const baseUrl = config.baseUrl || 'https://gw-1.api.piertwo.io';

    this.client = axios.create({
      baseURL: baseUrl,
      headers: {
        'Content-Type': 'application/json',
        'api-key': this.apiKey,
      },
    });
  }

  /**
   * Generate pre-signed exit messages for specified validator public keys.
   * 
   * Note: You are not guaranteed one result per public key provided.
   * Errors generating exit messages (usually caused by validator not being active 
   * or not being known to the system) will be handled silently and a result for 
   * this public key will not be included in the response.
   */
  async genPresignedExitMsg(pubkeys: string[]): Promise<ValidatorExitMessageResponse[]> {
    try {
      const response = await this.client.post<ApiResponse<ValidatorExitMessageResponse[]>>(
        '/ethereum/genPresignedExitMsg',
        { pubkeys }
      );
      return response.data.data;
    } catch (error) {
      this.handleError(error, 'genPresignedExitMsg');
      throw error;
    }
  }

  /**
   * Broadcast a pre-signed exit message to the beacon chain.
   */
  async broadcastPresignedExitMsg(
    exitMessage: ValidatorExitMessage
  ): Promise<BeaconNodeVoluntaryExitResponse> {
    try {
      const response = await this.client.post<ApiResponse<BeaconNodeVoluntaryExitResponse>>(
        '/ethereum/broadcastPresignedExitMsg',
        exitMessage
      );
      return response.data.data;
    } catch (error) {
      this.handleError(error, 'broadcastPresignedExitMsg');
      throw error;
    }
  }

  /**
   * Generate pre-signed exit messages and broadcast them in a single request.
   * This is a convenience method that combines genPresignedExitMsg and broadcast.
   * 
   * Returns an array of errors (empty if all successful).
   */
  async bulkWithdrawValidators(pubkeys: string[]): Promise<BulkWithdrawError[]> {
    try {
      const response = await this.client.post<ApiResponse<BulkWithdrawError[]>>(
        '/ethereum/bulkWithdrawValidators',
        { pubkeys }
      );
      return response.data.data;
    } catch (error) {
      this.handleError(error, 'bulkWithdrawValidators');
      throw error;
    }
  }

  /**
   * Get validator queue stats including estimated wait times.
   */
  async getValidatorQueueStats(): Promise<any> {
    try {
      const response = await this.client.get<ApiResponse<any>>(
        '/ethereum/validators/queueStats'
      );
      return response.data.data;
    } catch (error) {
      this.handleError(error, 'getValidatorQueueStats');
      throw error;
    }
  }

  private handleError(error: unknown, method: string): void {
    if (axios.isAxiosError(error)) {
      const axiosError = error as AxiosError<{ message?: string }>;
      const message = axiosError.response?.data?.message || axiosError.message;
      console.error(`[Pier2Client.${method}] Error:`, message);
      console.error('Status:', axiosError.response?.status);
      console.error('Response:', JSON.stringify(axiosError.response?.data, null, 2));
    } else {
      console.error(`[Pier2Client.${method}] Unknown error:`, error);
    }
  }
}

export default Pier2Client;
