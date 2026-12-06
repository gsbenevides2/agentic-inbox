/**
 * Tipos compartilhados entre o frontend e o worker para a integração com o
 * Gmail (API do Gmail via OAuth do Google).
 */

/**
 * Escopos pedidos: ler e alterar a caixa (lido, estrela, arquivar, lixeira) e
 * enviar e-mails. `gmail.modify` não permite exclusão definitiva: apagar aqui
 * manda a mensagem para a lixeira do Gmail.
 */
export const GMAIL_SCOPES = [
	"https://www.googleapis.com/auth/gmail.modify",
	"https://www.googleapis.com/auth/gmail.send",
] as const;

/** O que o frontend enxerga: o segredo e o token nunca voltam. */
export type GmailSettingsView = {
	clientId: string;
	hasClientSecret: boolean;
	/** Há um token de acesso válido guardado (conta conectada). */
	connected: boolean;
	/** Endereço da conta conectada. */
	accountEmail: string;
	lastSyncAt: string | null;
	/** Último erro de sincronização, se houver. */
	lastError: string | null;
	/** Conectado com um acesso antigo (só leitura): é preciso reconectar para sincronizar nos dois sentidos. */
	needsReconnect: boolean;
	/** Alterações feitas aqui que ainda não chegaram ao Gmail. */
	pendingChanges: number;
	/** URI que precisa estar cadastrada no cliente OAuth do Google. */
	redirectUri: string;
};

export type GmailSettingsUpdate = {
	clientId?: string;
	/** Omitido = mantém o atual. */
	clientSecret?: string;
};

export type GmailSyncResult = {
	imported: number;
	/** Alterações locais enviadas ao Gmail nesta rodada. */
	pushed: number;
	/** E-mails já existentes atualizados com mudanças vindas do Gmail. */
	pulled: number;
	/** Mensagens novas que ainda não couberam nesta rodada. */
	remaining: number;
};
