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

/** Cliente OAuth do Google, único para todas as contas: o segredo nunca volta. */
export type GmailClientView = {
	clientId: string;
	hasClientSecret: boolean;
	/** URI que precisa estar cadastrada no cliente OAuth do Google. */
	redirectUri: string;
};

export type GmailClientUpdate = {
	clientId?: string;
	/** Omitido = mantém o atual. */
	clientSecret?: string;
};

/** Estado da conta Gmail de uma caixa. */
export type GmailSettingsView = {
	/** A caixa foi criada a partir de uma conta Gmail. */
	isGmailAccount: boolean;
	/** Há um acesso válido guardado (conta conectada). */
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
