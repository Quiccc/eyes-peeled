import type { Locale } from '@shared/types';

/**
 * Push notification texts in every language. `{name}` is the other player's @username, `{emoji}` a reaction,
 * `{days}` a streak length, `{rank}` and `{total}` a place on the friends board.
 * Machine-translated first drafts: have a native speaker review them.
 */
export type PushKind =
  | 'daily'
  | 'friend_request'
  | 'friend_accepted'
  | 'passed'
  | 'reaction'
  | 'streak'
  | 'friend_done'
  | 'monthly'
  | 'monthly_won';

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
  streak: {
    en: { title: 'Keep your {days}-day streak 🔥', body: 'Find one of today’s words before the reset to keep it going.' },
    es: { title: '¡Mantén tu racha de {days} días! 🔥', body: 'Encuentra una de las palabras de hoy antes del reinicio para no perderla.' },
    'pt-BR': { title: 'Mantenha sua sequência de {days} dias 🔥', body: 'Encontre uma das palavras de hoje antes do reinício para não perdê-la.' },
    fr: { title: 'Garde ta série de {days} jours 🔥', body: 'Trouve un des mots du jour avant la réinitialisation pour la prolonger.' },
    de: { title: 'Halte deine {days}-Tage-Serie 🔥', body: 'Finde vor dem Reset eines der heutigen Wörter, damit sie weiterläuft.' },
    it: { title: 'Mantieni la tua serie di {days} giorni 🔥', body: 'Trova una delle parole di oggi prima del reset per non perderla.' },
    tr: { title: '{days} günlük serini koru 🔥', body: 'Seriyi sürdürmek için sıfırlanmadan önce bugünkü kelimelerden birini bul.' },
    ru: { title: 'Сохрани свою серию 🔥', body: 'Ты играешь {days} дн. подряд. Найди одно из сегодняшних слов до сброса, чтобы не прервать серию.' },
    id: { title: 'Pertahankan streak {days} harimu 🔥', body: 'Temukan satu kata hari ini sebelum reset agar streak-mu tetap berjalan.' },
    hi: { title: 'अपनी {days} दिन की स्ट्रीक बचाएँ 🔥', body: 'स्ट्रीक जारी रखने के लिए रीसेट से पहले आज का एक शब्द ढूँढें।' },
    ja: { title: '{days}日連続記録をキープしよう 🔥', body: 'リセット前に今日のワードを1つ見つけて、記録をつなげよう。' },
    ko: { title: '{days}일 연속 기록을 지켜요 🔥', body: '초기화 전에 오늘의 단어 하나를 찾아 기록을 이어가세요.' },
    'zh-Hans': { title: '保持你的 {days} 天连胜 🔥', body: '在重置前找到今天的任意一个词，让连胜继续。' },
  },
  friend_done: {
    en: { title: '{name} finished today’s hunt 🎯', body: 'They found every word. Can you keep up?' },
    es: { title: '{name} completó la búsqueda de hoy 🎯', body: 'Encontró todas las palabras. ¿Puedes seguirle el ritmo?' },
    'pt-BR': { title: '{name} terminou a caçada de hoje 🎯', body: 'Encontrou todas as palavras. Você consegue acompanhar?' },
    fr: { title: '{name} a fini la chasse du jour 🎯', body: 'Tous les mots sont trouvés. Sauras-tu suivre ?' },
    de: { title: '{name} hat die heutige Jagd geschafft 🎯', body: 'Alle Wörter gefunden. Hältst du mit?' },
    it: { title: '{name} ha completato la caccia di oggi 🎯', body: 'Ha trovato tutte le parole. Riesci a stare al passo?' },
    tr: { title: '{name} bugünkü avı tamamladı 🎯', body: 'Bütün kelimeleri buldu. Sen de yetişebilir misin?' },
    ru: { title: '{name} завершает сегодняшнюю охоту 🎯', body: 'Все слова найдены. Сможешь не отстать?' },
    id: { title: '{name} menyelesaikan perburuan hari ini 🎯', body: 'Semua kata sudah ditemukan. Bisakah kamu menyusul?' },
    hi: { title: '{name} ने आज की खोज पूरी कर ली 🎯', body: 'सारे शब्द मिल गए। क्या आप बराबरी कर पाएँगे?' },
    ja: { title: '{name} さんが今日のハントをコンプリート 🎯', body: 'すべてのワードを見つけました。あなたも続こう！' },
    ko: { title: '{name} 님이 오늘의 사냥을 완료했어요 🎯', body: '모든 단어를 찾았어요. 따라잡을 수 있나요?' },
    'zh-Hans': { title: '{name} 完成了今天的寻宝 🎯', body: '所有词都找到了。你能跟上吗？' },
  },
  monthly: {
    en: { title: 'Last month’s results 🏅', body: 'You finished #{rank} of {total} among your friends. A new month has started!' },
    es: { title: 'Resultados del mes pasado 🏅', body: 'Quedaste #{rank} de {total} entre tus amigos. ¡Empieza un nuevo mes!' },
    'pt-BR': { title: 'Resultados do mês passado 🏅', body: 'Você ficou em #{rank} de {total} entre seus amigos. Um novo mês começou!' },
    fr: { title: 'Résultats du mois dernier 🏅', body: 'Tu as fini #{rank} sur {total} parmi tes amis. Un nouveau mois commence !' },
    de: { title: 'Ergebnis vom letzten Monat 🏅', body: 'Platz {rank} von {total} unter deinen Freunden. Ein neuer Monat hat begonnen!' },
    it: { title: 'Risultati del mese scorso 🏅', body: 'Hai chiuso al #{rank} posto su {total} tra i tuoi amici. È iniziato un nuovo mese!' },
    tr: { title: 'Geçen ayın sonuçları 🏅', body: 'Arkadaşların arasında {total} kişide {rank}. oldun. Yeni ay başladı!' },
    ru: { title: 'Итоги прошлого месяца 🏅', body: 'Ты на {rank}-м месте из {total} среди друзей. Начался новый месяц!' },
    id: { title: 'Hasil bulan lalu 🏅', body: 'Kamu di peringkat #{rank} dari {total} di antara temanmu. Bulan baru sudah dimulai!' },
    hi: { title: 'पिछले महीने के नतीजे 🏅', body: 'दोस्तों में आप {total} में से #{rank} पर रहे। नया महीना शुरू हो गया!' },
    ja: { title: '先月の結果 🏅', body: 'フレンド{total}人中{rank}位でした。新しい月が始まりました！' },
    ko: { title: '지난달 결과 🏅', body: '친구 {total}명 중 {rank}위를 했어요. 새로운 달이 시작됐어요!' },
    'zh-Hans': { title: '上月成绩 🏅', body: '你在 {total} 位好友中排名第 {rank}。新的一个月开始了！' },
  },
  monthly_won: {
    en: { title: 'You won last month! 🏆', body: 'You finished #1 of {total} among your friends. Can you defend your crown?' },
    es: { title: '¡Ganaste el mes pasado! 🏆', body: 'Quedaste #1 de {total} entre tus amigos. ¿Podrás defender la corona?' },
    'pt-BR': { title: 'Você venceu o mês passado! 🏆', body: 'Você ficou em #1 de {total} entre seus amigos. Consegue defender a coroa?' },
    fr: { title: 'Tu as gagné le mois dernier ! 🏆', body: 'Tu as fini #1 sur {total} parmi tes amis. Sauras-tu garder ta couronne ?' },
    de: { title: 'Du hast den letzten Monat gewonnen! 🏆', body: 'Platz 1 von {total} unter deinen Freunden. Kannst du deine Krone verteidigen?' },
    it: { title: 'Hai vinto il mese scorso! 🏆', body: 'Hai chiuso al primo posto su {total} tra i tuoi amici. Riuscirai a difendere la corona?' },
    tr: { title: 'Geçen ayı kazandın! 🏆', body: 'Arkadaşların arasında {total} kişide birinci oldun. Tacını koruyabilecek misin?' },
    ru: { title: 'Победа в прошлом месяце! 🏆', body: 'Ты на 1-м месте из {total} среди друзей. Сможешь удержать корону?' },
    id: { title: 'Kamu juara bulan lalu! 🏆', body: 'Kamu peringkat #1 dari {total} di antara temanmu. Bisakah kamu mempertahankan mahkota?' },
    hi: { title: 'पिछला महीना आपने जीता! 🏆', body: 'दोस्तों में आप {total} में से #1 पर रहे। क्या आप ताज बचा पाएँगे?' },
    ja: { title: '先月は1位でした！🏆', body: 'フレンド{total}人中1位！王座を守れるかな？' },
    ko: { title: '지난달 1등이에요! 🏆', body: '친구 {total}명 중 1위를 했어요. 왕관을 지킬 수 있을까요?' },
    'zh-Hans': { title: '你赢得了上个月！🏆', body: '你在 {total} 位好友中排名第一。能卫冕吗？' },
  },
};

const fill = (template: string, params: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => params[key] ?? match);

export function pushText(kind: PushKind, locale: Locale, params: Record<string, string> = {}): Text {
  const text = PUSH_MESSAGES[kind][locale] ?? PUSH_MESSAGES[kind].en;
  return { title: fill(text.title, params), body: fill(text.body, params) };
}
