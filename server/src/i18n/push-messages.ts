import type { Locale } from '@shared/types';

/**
 * Push notification texts in every language. `{name}` is the other player's @username, `{emoji}` a reaction.
 * Machine-translated first drafts: have a native speaker review them.
 */
export type PushKind = 'daily' | 'friend_request' | 'friend_accepted' | 'passed' | 'reaction';

type Text = { title: string; body: string };

export const PUSH_MESSAGES: Record<PushKind, Record<Locale, Text>> = {
  daily: {
    en: { title: 'New words are live 👀', body: 'Three new things to find today. Spot them early for more points!' },
    es: { title: '¡Nuevas palabras! 👀', body: 'Hoy hay tres cosas nuevas que encontrar. ¡Cuanto antes, más puntos!' },
    'pt-BR': { title: 'Palavras novas no ar 👀', body: 'Três coisas novas para encontrar hoje. Quanto antes, mais pontos!' },
    fr: {
      title: 'Nouveaux mots en ligne 👀',
      body: 'Trois nouvelles choses à trouver aujourd’hui. Plus tôt tu les trouves, plus tu gagnes de points !',
    },
    de: { title: 'Neue Wörter sind da 👀', body: 'Heute gibt es drei neue Dinge zu finden. Je früher, desto mehr Punkte!' },
    it: { title: 'Nuove parole online 👀', body: 'Oggi ci sono tre nuove cose da trovare. Prima le trovi, più punti fai!' },
    tr: { title: 'Yeni kelimeler geldi 👀', body: 'Bugün bulman gereken üç yeni şey var. Ne kadar erken, o kadar çok puan!' },
    ru: { title: 'Новые слова уже здесь 👀', body: 'Сегодня нужно найти три новые вещи. Чем раньше, тем больше очков!' },
    id: { title: 'Kata baru sudah tayang 👀', body: 'Ada tiga hal baru untuk ditemukan hari ini. Makin cepat, makin banyak poin!' },
    hi: { title: 'नए शब्द आ गए 👀', body: 'आज ढूँढने के लिए तीन नई चीज़ें हैं। जितनी जल्दी, उतने ज़्यादा पॉइंट!' },
    ja: { title: '新しいワードが公開されました 👀', body: '今日は3つの新しいものを探そう。早く見つけるほどポイントアップ！' },
    ko: { title: '새 단어가 공개됐어요 👀', body: '오늘 찾을 새로운 물건 세 가지! 빨리 찾을수록 점수가 높아요.' },
    'zh-Hans': { title: '新词上线啦 👀', body: '今天有三样新东西等你去找。越早找到，分数越高！' },
  },
  friend_request: {
    en: { title: 'New friend request', body: '{name} wants to hunt with you.' },
    es: { title: 'Nueva solicitud de amistad', body: '{name} quiere cazar contigo.' },
    'pt-BR': { title: 'Novo pedido de amizade', body: '{name} quer caçar com você.' },
    fr: { title: 'Nouvelle demande d’ami', body: '{name} veut chasser avec toi.' },
    de: { title: 'Neue Freundschaftsanfrage', body: '{name} will mit dir auf die Jagd gehen.' },
    it: { title: 'Nuova richiesta di amicizia', body: '{name} vuole andare a caccia con te.' },
    tr: { title: 'Yeni arkadaşlık isteği', body: '{name} seninle avlanmak istiyor.' },
    ru: { title: 'Новая заявка в друзья', body: '{name} хочет охотиться вместе с тобой.' },
    id: { title: 'Permintaan teman baru', body: '{name} ingin berburu bersamamu.' },
    hi: { title: 'नई फ़्रेंड रिक्वेस्ट', body: '{name} आपके साथ खोज करना चाहते हैं।' },
    ja: { title: '新しいフレンド申請', body: '{name} さんが一緒に探したがっています。' },
    ko: { title: '새 친구 요청', body: '{name} 님이 함께 찾고 싶어 해요.' },
    'zh-Hans': { title: '新的好友请求', body: '{name} 想和你一起寻宝。' },
  },
  friend_accepted: {
    en: { title: 'You have a new friend', body: '{name} accepted your friend request. See what they found today!' },
    es: { title: 'Tienes un nuevo amigo', body: '{name} aceptó tu solicitud. ¡Mira qué encontró hoy!' },
    'pt-BR': { title: 'Você tem um novo amigo', body: '{name} aceitou seu pedido. Veja o que encontrou hoje!' },
    fr: { title: 'Tu as un nouvel ami', body: '{name} a accepté ta demande. Regarde ses trouvailles du jour !' },
    de: { title: 'Du hast einen neuen Freund', body: '{name} hat deine Anfrage angenommen. Schau, was heute gefunden wurde!' },
    it: { title: 'Hai un nuovo amico', body: '{name} ha accettato la tua richiesta. Guarda cosa ha trovato oggi!' },
    tr: { title: 'Yeni bir arkadaşın var', body: '{name} arkadaşlık isteğini kabul etti. Bugün neler bulduğuna bak!' },
    ru: { title: 'У тебя новый друг', body: '{name} принимает твою заявку. Посмотри, что найдено сегодня!' },
    id: { title: 'Kamu punya teman baru', body: '{name} menerima permintaan temanmu. Lihat temuannya hari ini!' },
    hi: { title: 'आपका नया दोस्त', body: '{name} ने आपकी रिक्वेस्ट स्वीकार कर ली। देखें आज उन्होंने क्या ढूँढा!' },
    ja: { title: '新しいフレンドができました', body: '{name} さんが申請を承認しました。今日の発見を見てみよう！' },
    ko: { title: '새 친구가 생겼어요', body: '{name} 님이 친구 요청을 수락했어요. 오늘 무엇을 찾았는지 확인해 보세요!' },
    'zh-Hans': { title: '你有了新好友', body: '{name} 接受了你的好友请求。看看 TA 今天找到了什么！' },
  },
  passed: {
    en: { title: 'You’ve been passed! 🏃', body: '{name} just moved ahead of you on the friends board.' },
    es: { title: '¡Te han adelantado! 🏃', body: '{name} acaba de superarte en la tabla de amigos.' },
    'pt-BR': { title: 'Você foi ultrapassado! 🏃', body: '{name} acabou de passar você no ranking de amigos.' },
    fr: { title: 'On t’a dépassé ! 🏃', body: '{name} vient de passer devant toi au classement des amis.' },
    de: { title: 'Du wurdest überholt! 🏃', body: '{name} ist dir in der Freundesrangliste gerade vorbeigezogen.' },
    it: { title: 'Ti hanno superato! 🏃', body: '{name} ti ha appena superato nella classifica degli amici.' },
    tr: { title: 'Geçildin! 🏃', body: '{name} arkadaş sıralamasında az önce seni geçti.' },
    ru: { title: 'Тебя обогнали! 🏃', body: '{name} только что обходит тебя в рейтинге друзей.' },
    id: { title: 'Kamu tersalip! 🏃', body: '{name} baru saja menyalipmu di papan peringkat teman.' },
    hi: { title: 'आप पीछे रह गए! 🏃', body: '{name} अभी-अभी दोस्तों की लीडरबोर्ड पर आपसे आगे निकल गए।' },
    ja: { title: '抜かれました！🏃', body: '{name} さんがフレンドランキングであなたを追い抜きました。' },
    ko: { title: '추월당했어요! 🏃', body: '{name} 님이 친구 순위에서 방금 앞질렀어요.' },
    'zh-Hans': { title: '你被超越了！🏃', body: '{name} 刚刚在好友榜上超过了你。' },
  },
  reaction: {
    en: { title: 'New reaction {emoji}', body: '{name} reacted to your find.' },
    es: { title: 'Nueva reacción {emoji}', body: '{name} reaccionó a tu hallazgo.' },
    'pt-BR': { title: 'Nova reação {emoji}', body: '{name} reagiu ao seu achado.' },
    fr: { title: 'Nouvelle réaction {emoji}', body: '{name} a réagi à ta trouvaille.' },
    de: { title: 'Neue Reaktion {emoji}', body: '{name} hat auf deinen Fund reagiert.' },
    it: { title: 'Nuova reazione {emoji}', body: '{name} ha reagito alla tua scoperta.' },
    tr: { title: 'Yeni tepki {emoji}', body: '{name} bulduğuna tepki verdi.' },
    ru: { title: 'Новая реакция {emoji}', body: '{name} реагирует на твою находку.' },
    id: { title: 'Reaksi baru {emoji}', body: '{name} bereaksi pada temuanmu.' },
    hi: { title: 'नई प्रतिक्रिया {emoji}', body: '{name} ने आपकी खोज पर प्रतिक्रिया दी।' },
    ja: { title: '新しいリアクション {emoji}', body: '{name} さんがあなたの発見にリアクションしました。' },
    ko: { title: '새 반응 {emoji}', body: '{name} 님이 내 발견에 반응했어요.' },
    'zh-Hans': { title: '新回应 {emoji}', body: '{name} 回应了你的发现。' },
  },
};

const fill = (template: string, params: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => params[key] ?? match);

export function pushText(kind: PushKind, locale: Locale, params: Record<string, string> = {}): Text {
  const text = PUSH_MESSAGES[kind][locale] ?? PUSH_MESSAGES[kind].en;
  return { title: fill(text.title, params), body: fill(text.body, params) };
}
