import type { PlayerAvatar, RoleConfig, RoleId, RolePreset, RuleConfig } from './types.ts';

export const ROLE_IDS: RoleId[] = [
  'villager',
  'seer',
  'guard',
  'witch',
  'hunter',
  'cupid',
  'elder',
  'little_girl',
  'defender',
  'priest',
  'medium',
  'detective',
  'moon_maiden',
  'jailer',
  'werewolf',
  'alpha_wolf',
  'white_wolf',
  'wolf_cub',
  'big_bad_wolf',
  'cursed_wolf',
  'lone_wolf',
  'tanner',
  'serial_killer',
  'piper',
  'wild_child',
  'doppelganger',
];

export const ROLE_DEFINITIONS: Record<RoleId, RoleConfig> = {
  // ===== VILLAGE (14) =====
  villager: {
    id: 'villager',
    name: 'Dân làng',
    englishName: 'Villager',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Không có kỹ năng ban đêm, dùng suy luận và lá phiếu ban ngày.',
    abilityDesc: 'Lắng nghe lời khai, tìm ra mâu thuẫn và cùng làng biểu quyết treo cổ Ma sói.',
    triggerCondition: 'Hoạt động vào ban ngày trong giai đoạn thảo luận và bỏ phiếu.',
    actionTiming: 'Ban ngày',
    usesLimit: 'Không giới hạn phiếu bầu',
    validTargets: 'Người chơi còn sống',
    failCondition: 'Không có',
    interactions: 'Không chịu ảnh hưởng từ phong ấn năng lực Già làng.',
    winCondition: 'Toàn bộ phe Sói có nanh và Sát nhân hàng loạt bị loại.',
    usageTip: 'Theo dõi ai thay đổi lý do bỏ phiếu đột ngột và ai luôn né tránh đưa ra nhận định về đàn Sói.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 4,
    maxCount: 10,
  },
  seer: {
    id: 'seer',
    name: 'Tiên tri',
    englishName: 'Seer',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Mỗi đêm soi một người chơi để biết người đó thuộc phe Dân hay phe khác.',
    abilityDesc: 'Chọn một người còn sống mỗi đêm. Kết quả chỉ cho biết mục tiêu thuộc phe Dân (xanh) hay phe khác (đỏ), không tiết lộ vai trò.',
    triggerCondition: 'Gọi mỗi đêm khi còn sống và năng lực Dân chưa bị phong ấn.',
    actionTiming: 'Ban đêm (Ưu tiên cao)',
    usesLimit: '1 lần / đêm',
    validTargets: '1 người chơi còn sống khác',
    failCondition: 'Không thể soi người đã chết hoặc chính mình.',
    interactions: 'Phe Sói và phe thứ ba hiển thị đỏ. Sói nguyền chưa hóa sói vẫn thuộc phe Dân; người đã bị Sói đầu đàn nhiễm trùng hiển thị đỏ.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Giữ kín danh tính trong những đêm đầu trừ khi phát hiện mục tiêu nguy hiểm.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 4,
    maxCount: 2,
    nightOrder: 14,
  },
  guard: {
    id: 'guard',
    name: 'Bảo vệ',
    englishName: 'Bodyguard',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Mỗi đêm che chở một người khỏi răng nanh Ma sói.',
    abilityDesc: 'Đặt lá chắn lên một người sống để chặn đòn cắn của đàn Sói trong đêm đó.',
    triggerCondition: 'Mặc định không được bảo vệ cùng một người hai đêm liên tiếp.',
    actionTiming: 'Ban đêm',
    usesLimit: '1 lần / đêm',
    validTargets: '1 người sống (trừ mục tiêu đêm trước nếu bật luật)',
    failCondition: 'Không chặn được bình độc Phù thủy hoặc dao Sát nhân hàng loạt.',
    interactions: 'Bảo vệ Già làng khỏi Sói giúp Già làng không tốn lớp khiên sinh mệnh.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Đoán hướng tấn công của Sói dựa trên những người lên tiếng dẫn dắt mạnh ban ngày.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 5,
    maxCount: 1,
    nightOrder: 11,
  },
  witch: {
    id: 'witch',
    name: 'Phù thủy',
    englishName: 'Witch',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Sở hữu một bình cứu và một bình độc duy nhất cho toàn trận.',
    abilityDesc: 'Biết nạn nhân chính của đàn Sói (nếu còn bình cứu). Dùng bình cứu hủy đòn Sói hoặc bình độc hạ gục bất kỳ ai.',
    triggerCondition: 'Mỗi bình chỉ dùng đúng 1 lần trong cả trận.',
    actionTiming: 'Ban đêm (cuối đêm)',
    usesLimit: '1 cứu + 1 độc toàn trận',
    validTargets: 'Cứu nạn nhân Sói / Độc 1 người sống bất kỳ',
    failCondition: 'Không dùng lại bình đã cạn; mặc định không tự cứu và không dùng 2 bình cùng đêm.',
    interactions: 'Bình độc xuyên qua Bảo vệ, Hộ vệ và lớp khiên Già làng.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Giữ bình độc cho những đêm then chốt khi bạn đã suy luận chắc chắn.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 5,
    maxCount: 1,
    nightOrder: 17,
  },
  hunter: {
    id: 'hunter',
    name: 'Thợ săn',
    englishName: 'Hunter',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Khi gục ngã, có quyền nổ súng kéo theo một người khác.',
    abilityDesc: 'Khi chết vì bất kỳ nguyên nhân nào, Thợ săn có quyền chọn bắn hạ một người còn sống trước khi rời cuộc chơi.',
    triggerCondition: 'Kích hoạt ở pha Phán quyết sau cái chết nếu trận đấu chưa kết thúc.',
    actionTiming: 'Ngay khi chết',
    usesLimit: '1 phát duy nhất',
    validTargets: '1 người chơi còn sống',
    failCondition: 'Hết giờ không chọn sẽ tự động buông súng.',
    interactions: 'Phát súng có thể kích hoạt phản ứng dây chuyền Cặp đôi hoặc Sói con.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Luôn ghi nhớ nghi phạm số một của bạn.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 6,
    maxCount: 1,
  },
  cupid: {
    id: 'cupid',
    name: 'Cupid',
    englishName: 'Cupid',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Đêm đầu tiên ghép đôi hai người yêu nhau định mệnh.',
    abilityDesc: 'Hai người yêu nhau biết mặt nhau. Nếu một người chết, người kia chết theo vì trái tim vỡ.',
    triggerCondition: 'Chỉ kích hoạt duy nhất vào Đêm 1.',
    actionTiming: 'Đêm 1',
    usesLimit: '1 lần toàn trận',
    validTargets: '2 người chơi còn sống khác nhau',
    failCondition: 'Không thể ghép đôi 1 người với chính họ.',
    interactions: 'Cặp đôi khác phe (Dân + Sói) thắng riêng nếu là 2 người cuối cùng còn sống.',
    winCondition: 'Phe Dân thắng (hoặc Cặp đôi nếu tự ghép mình với phe khác).',
    usageTip: 'Ghép đôi tạo nên biến số kịch tính nhất của cả ván đấu.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 6,
    maxCount: 1,
    nightOrder: 1,
  },
  elder: {
    id: 'elder',
    name: 'Già làng',
    englishName: 'Elder',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Chịu được một lần tấn công của Ma sói nhờ kinh nghiệm trường tồn.',
    abilityDesc: 'Lần đầu bị Sói cắn không được bảo vệ sẽ chỉ mất lớp khiên sinh mệnh. Vẫn chết ngay bởi độc hoặc treo cổ.',
    triggerCondition: 'Nếu bị dân làng treo cổ (khi bật luật phạt), các vai trò Dân mất kỹ năng đêm.',
    actionTiming: 'Thụ động',
    usesLimit: '1 lần đỡ đòn Sói',
    validTargets: 'Không',
    failCondition: 'Bị Phù thủy độc hoặc Sát nhân hạ vẫn tử vong ngay.',
    interactions: 'Được Bảo vệ/Cứu trong đêm Sói cắn thì không tốn lớp khiên.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Khéo léo chứng minh mình vô tội để tránh bị treo cổ oan uổng.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
  },
  little_girl: {
    id: 'little_girl',
    name: 'Cô bé',
    englishName: 'Little Girl',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Có thể lén hé mắt nhìn đàn Sói với cơ hội và rủi ro rõ ràng.',
    abilityDesc: 'Mỗi đêm chọn ngủ yên hoặc hé mắt: 35% thấy bóng 1 Ma sói ngẫu nhiên, nhưng kèm 30% rủi ro bị Sói bắt gặp và cắn gục.',
    triggerCondition: 'Khi còn sống và còn ít nhất 1 Ma sói.',
    actionTiming: 'Ban đêm',
    usesLimit: 'Tùy chọn mỗi đêm',
    validTargets: 'Không chọn mục tiêu',
    failCondition: 'Nếu bị bắt gặp, đòn tấn công Sói sẽ nhắm thêm vào Cô bé.',
    interactions: 'Bảo vệ hoặc Hộ vệ có thể chặn đòn nếu Cô bé bị bắt gặp.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Dùng khi ngôi làng đang bế tắc thông tin.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 6,
    maxCount: 1,
    nightOrder: 7,
  },
  defender: {
    id: 'defender',
    name: 'Hộ vệ',
    englishName: 'Defender',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Dựng kết giới thép bảo vệ một đồng đội khỏi cả Sói lẫn Sát nhân.',
    abilityDesc: 'Khác với Bảo vệ thường, kết giới của Hộ vệ chặn được cả răng nanh Sói, Sói lớn và dao của Sát nhân hàng loạt.',
    triggerCondition: 'Không được tự bảo vệ chính mình và không lặp lại cùng một mục tiêu hai đêm liên tiếp.',
    actionTiming: 'Ban đêm',
    usesLimit: '1 lần / đêm',
    validTargets: '1 người chơi còn sống khác (khác đêm trước)',
    failCondition: 'Vẫn không chặn được bình độc của Phù thủy.',
    interactions: 'Hoàn hảo khi ván đấu có Sát nhân hàng loạt.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Hợp tác cùng Tiên tri hoặc Mục sư để tạo thành lá chắn thép.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 12,
  },
  priest: {
    id: 'priest',
    name: 'Mục sư',
    englishName: 'Priest',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Nắm giữ 1 bình Nước thánh dùng để thanh tẩy Ma sói.',
    abilityDesc: 'Chọn 1 người sống để rảy Nước thánh. Nếu là Ma sói, kẻ đó gục ngã ngay lập tức xuyên mọi lớp giáp; nếu vô tội, bình nước cạn và không gây sát thương.',
    triggerCondition: 'Dùng 1 lần duy nhất cả trận.',
    actionTiming: 'Ban đêm',
    usesLimit: '1 lần toàn trận',
    validTargets: '1 người sống khác',
    failCondition: 'Nếu dùng nhầm lên người vô tội, Mục sư mất Nước thánh và nhận thông báo riêng.',
    interactions: 'Nước thánh thanh tẩy được cả Sói nguyền đã hóa sói và Sói trắng.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Chờ đến khi bạn chắc chắn đến 90% mới vung bình Nước thánh.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 13,
  },
  medium: {
    id: 'medium',
    name: 'Gọi hồn',
    englishName: 'Medium',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Mỗi đêm triệu hồi linh hồn 1 người đã chết để biết thân phận Sói.',
    abilityDesc: 'Hữu ích nhất khi luật không lộ vai trò lúc chết: kiểm tra một người đã khuất xem họ từng thuộc phe Sói hay không.',
    triggerCondition: 'Chỉ gọi khi có ít nhất 1 người đã chết.',
    actionTiming: 'Ban đêm',
    usesLimit: '1 lần / đêm',
    validTargets: '1 người chơi đã chết',
    failCondition: 'Không thể soi người còn sống.',
    interactions: 'Nhìn thấu cả Sói đầu đàn, Sói lớn và Sói con.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Giúp cả làng biết chắc liệu người vừa bị treo cổ có thực sự là Sói.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 15,
  },
  detective: {
    id: 'detective',
    name: 'Thám tử',
    englishName: 'Detective',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'So sánh 2 người chơi mỗi đêm để biết họ có cùng phe hay không.',
    abilityDesc: 'Chọn 2 người sống khác nhau; máy chủ trả về kết quả bí mật: CÙNG PHE hoặc KHÁC PHE (phân nhóm Dân / Sói / Thứ ba).',
    triggerCondition: 'Còn sống và có ít nhất 2 người chơi khác.',
    actionTiming: 'Ban đêm',
    usesLimit: '1 lần / đêm',
    validTargets: '2 người chơi còn sống khác nhau',
    failCondition: 'Chỉ trả về cùng/khác phe, không tiết lộ tên vai trò cụ thể.',
    interactions: 'Ghép 1 người đã rõ vô tội với 1 nghi phạm sẽ cho kết quả cực kỳ giá trị.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Lập sơ đồ các cặp đã kiểm tra để nhanh chóng khoanh vùng phe Sói.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 16,
  },
  moon_maiden: {
    id: 'moon_maiden',
    name: 'Nguyệt nữ',
    englishName: 'Moon Maiden',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Mỗi đêm ngủ cùng một người để vô hiệu hóa kỹ năng đêm của họ.',
    abilityDesc: 'Chọn một người còn sống khác. Trong đêm đó, người được chọn không thể thực hiện hành động kỹ năng ban đêm.',
    triggerCondition: 'Còn sống và có ít nhất một người chơi khác.',
    actionTiming: 'Ban đêm',
    usesLimit: '1 người / đêm',
    validTargets: '1 người chơi còn sống khác',
    failCondition: 'Không thể chọn chính mình; không có hiệu lực nếu người chơi đã chết trước khi lượt kỹ năng diễn ra.',
    interactions: 'Kỹ năng của mục tiêu bị vô hiệu hóa nhưng số phận, cặp đôi hoặc khiên thụ động không bị thay đổi.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Ưu tiên ngủ cùng vai trò Sói hoặc vai trò thông tin mạnh để chặn đòn quyết định.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 3,
  },
  jailer: {
    id: 'jailer',
    name: 'Kẻ cầm tù',
    englishName: 'Jailer',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân làng',
    shortDesc: 'Cầm tù một người mỗi đêm để tra hỏi riêng bằng voice và có thể bắn một lần.',
    abilityDesc: 'Chọn một người còn sống để tạo kênh voice riêng giữa bạn và người đó trong đêm. Một lần duy nhất trong trận, bạn có thể dùng kết quả tra hỏi để bắn hạ mục tiêu.',
    triggerCondition: 'Còn sống và có ít nhất một người chơi khác.',
    actionTiming: 'Ban đêm',
    usesLimit: 'Cầm tù mỗi đêm · Bắn tối đa 1 lần cả trận',
    validTargets: '1 người chơi còn sống khác',
    failCondition: 'Không thể bắn lại sau khi đã dùng; mục tiêu bị Hộ vệ chặn sẽ sống sót.',
    interactions: 'Chỉ Kẻ cầm tù và tù nhân ở kênh voice riêng trong đêm; phát súng bị Hộ vệ chặn.',
    winCondition: 'Phe Dân làng chiến thắng.',
    usageTip: 'Tra hỏi vai trò đáng ngờ trước khi dùng phát súng duy nhất.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 6,
  },

  // ===== WEREWOLF (7) =====
  werewolf: {
    id: 'werewolf',
    name: 'Ma sói',
    englishName: 'Werewolf',
    faction: 'WOLF',
    factionLabel: 'Phe Ma sói',
    shortDesc: 'Săn mồi cùng đàn Sói mỗi đêm và ngụy trang ban ngày.',
    abilityDesc: 'Thức dậy trong kênh riêng của Sói mỗi đêm để thống nhất 1 nạn nhân.',
    triggerCondition: 'Mỗi đêm khi còn sống.',
    actionTiming: 'Ban đêm',
    usesLimit: '1 biểu quyết / đêm',
    validTargets: 'Người chơi không thuộc đàn Sói',
    failCondition: 'Bị chặn nếu mục tiêu được Bảo vệ, Hộ vệ hoặc Phù thủy cứu.',
    interactions: 'Cắn Sói nguyền sẽ biến người đó thành Ma sói mới thay vì giết.',
    winCondition: 'Số Sói có nanh ≥ số người còn lại (không có Sát nhân / Cặp đôi cản).',
    usageTip: 'Phối hợp nhịp nhàng nhưng tránh bênh vực đồng bọn quá lộ liễu.',
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 4,
    maxCount: 5,
    nightOrder: 4,
  },
  alpha_wolf: {
    id: 'alpha_wolf',
    name: 'Sói đầu đàn',
    englishName: 'Alpha Wolf',
    faction: 'WOLF',
    factionLabel: 'Phe Ma sói',
    shortDesc: 'Một lần duy nhất trong trận có thể lây nhiễm nạn nhân thành Ma sói.',
    abilityDesc: 'Săn cùng đàn mỗi đêm. Có quyền kích hoạt Lây nhiễm lên nạn nhân chính của Sói để biến người đó thành Ma sói mới thay vì hạ sát.',
    triggerCondition: 'Dùng tối đa 1 lần toàn trận sau lượt đàn Sói.',
    actionTiming: 'Ban đêm (sau Sói)',
    usesLimit: '1 lần lây nhiễm toàn trận',
    validTargets: 'Nạn nhân Sói đêm đó (nếu chưa bị Bảo vệ)',
    failCondition: 'Không lây nhiễm được nếu nạn nhân đã được Phù thủy cứu hoặc trúng độc.',
    interactions: 'Người bị lây nhiễm giữ bí mật phe mới và thức dậy cùng đàn Sói từ đêm sau.',
    winCondition: 'Phe Ma sói chiến thắng.',
    usageTip: 'Lây nhiễm vào vai trò có uy tín cao trong làng để phá vỡ toàn bộ niềm tin của phe Dân.',
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 5,
  },
  white_wolf: {
    id: 'white_wolf',
    name: 'Sói trắng',
    englishName: 'White Wolf',
    faction: 'SOLO',
    factionLabel: 'Phe Thứ ba',
    shortDesc: 'Săn cùng bầy Sói nhưng đêm chẵn có thể phản bội cắn một Sói khác.',
    abilityDesc: 'Tham gia biểu quyết Sói mỗi đêm. Vào đêm chẵn (2, 4, 6...), có thể hạ gục 1 thành viên khác trong đàn Sói.',
    triggerCondition: 'Chỉ đêm chẵn và còn ít nhất 1 Sói khác sống.',
    actionTiming: 'Ban đêm (lượt Sói & đêm chẵn)',
    usesLimit: '1 lần mỗi đêm chẵn',
    validTargets: '1 Ma sói khác còn sống',
    failCondition: 'Có thể bị chặn bởi Bảo vệ / Hộ vệ.',
    interactions: 'Phải loại sạch cả đàn Sói lẫn phe Dân để độc chiếm chiến thắng.',
    winCondition: 'Trở thành người duy nhất còn sống sót.',
    usageTip: 'Đợi phe Dân yếu đi rồi mới thanh trừng đồng loại.',
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 8,
  },
  wolf_cub: {
    id: 'wolf_cub',
    name: 'Sói con',
    englishName: 'Wolf Cub',
    faction: 'WOLF',
    factionLabel: 'Phe Ma sói',
    shortDesc: 'Khi chết sẽ chọc giận đàn Sói, cho phép cắn 2 người đêm sau.',
    abilityDesc: 'Hành động giống Ma sói thường. Khi chết (đêm hay ngày), cơn thịnh nộ giúp đàn Sói săn 2 mục tiêu vào đêm kế tiếp.',
    triggerCondition: 'Kích hoạt 1 lần khi Sói con chết.',
    actionTiming: 'Ban đêm & Khi chết',
    usesLimit: 'Nội tại 1 lần',
    validTargets: 'Người không thuộc đàn Sói',
    failCondition: 'Không cộng dồn quá 2 nạn nhân.',
    interactions: 'Cực kỳ nguy hiểm khi kết hợp với Sói lớn xấu xa.',
    winCondition: 'Phe Ma sói chiến thắng.',
    usageTip: 'Đôi khi sự hy sinh đúng lúc giúp bầy Sói lật ngược hoàn toàn thế trận.',
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 4,
  },
  big_bad_wolf: {
    id: 'big_bad_wolf',
    name: 'Sói lớn xấu xa',
    englishName: 'Big Bad Wolf',
    faction: 'WOLF',
    factionLabel: 'Phe Ma sói',
    shortDesc: 'Khi chưa có Ma sói nào bị chết, được cắn thêm 1 nạn nhân riêng mỗi đêm.',
    abilityDesc: 'Săn cùng đàn Sói và có thêm 1 lượt cắn độc lập mỗi đêm miễn là chưa có thành viên bầy Sói nào ngã xuống.',
    triggerCondition: 'Tất cả thành viên bầy Sói gốc vẫn đang còn sống.',
    actionTiming: 'Ban đêm (sau đàn Sói)',
    usesLimit: '1 lần / đêm (khi chưa mất Sói)',
    validTargets: '1 người chơi không thuộc đàn Sói',
    failCondition: 'Mất kỹ năng cắn thêm ngay khi có 1 Sói bất kỳ tử vong.',
    interactions: 'Đòn cắn riêng vẫn bị chặn bởi Bảo vệ / Hộ vệ.',
    winCondition: 'Phe Ma sói chiến thắng.',
    usageTip: 'Tạo áp lực tối đa trong 2 đêm đầu trước khi dân làng kịp phản công.',
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 9,
    maxCount: 1,
    nightOrder: 6,
  },
  cursed_wolf: {
    id: 'cursed_wolf',
    name: 'Sói nguyền',
    englishName: 'Cursed Wolf',
    faction: 'VILLAGE',
    factionLabel: 'Phe Dân (có thể biến đổi)',
    shortDesc: 'Khởi đầu như Dân làng; nếu bị Sói cắn sẽ hóa thành Ma sói thay vì chết.',
    abilityDesc: 'Ban đầu đứng về phe Dân và Tiên tri soi ra Vô tội. Nếu trở thành mục tiêu không được bảo vệ của đàn Sói, lời nguyền thức tỉnh và biến bạn thành Ma sói thực thụ.',
    triggerCondition: 'Bị Sói cắn mà không có khiên bảo vệ.',
    actionTiming: 'Thụ động',
    usesLimit: 'Biến đổi 1 lần duy nhất',
    validTargets: 'Không',
    failCondition: 'Vẫn chết bình thường nếu bị treo cổ, đầu độc hoặc Sát nhân hạ.',
    interactions: 'Sau khi hóa Sói, Tiên tri sẽ soi thấy là Ma sói và bạn gia nhập kênh Sói.',
    winCondition: 'Theo phe hiện tại (Dân trước khi hóa, Sói sau khi hóa).',
    usageTip: 'Nếu chưa biến hình hãy chơi hết mình cho phe Dân!',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1,
  },
  lone_wolf: {
    id: 'lone_wolf',
    name: 'Sói cô độc',
    englishName: 'Lone Wolf',
    faction: 'WOLF',
    factionLabel: 'Phe Ma sói (độc lập)',
    shortDesc: 'Săn cùng bầy Sói nhưng chỉ thắng khi mình bạn là Ma sói cuối cùng sống sót.',
    abilityDesc: 'Hoạt động trong kênh đàn Sói nhưng đòi hỏi toàn bộ các con Sói khác phải ngã xuống khi phe Sói thắng thì mới được tính chiến thắng.',
    triggerCondition: 'Khi phe Sói chiến thắng.',
    actionTiming: 'Ban đêm (cùng Sói)',
    usesLimit: '1 biểu quyết / đêm',
    validTargets: 'Người chơi không thuộc đàn Sói',
    failCondition: 'Nếu còn đồng bọn Sói khác sống lúc kết trận, Sói cô độc thua.',
    interactions: 'Có thể khéo léo dẫn dắt dân làng treo cổ đồng đội để độc hưởng chiến thắng.',
    winCondition: 'Phe Sói thắng và chỉ duy nhất Sói cô độc còn sống trong bầy.',
    usageTip: 'Ngụy trang hoàn hảo để tồn tại đến cuối ván.',
    appearsAsWolfToSeer: true,
    isNightWolfPack: true,
    countsAsWolfForWin: true,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 4,
  },

  // ===== THIRD PARTY (5) =====
  tanner: {
    id: 'tanner',
    name: 'Chán đời',
    englishName: 'Jester / Tanner',
    faction: 'SOLO',
    factionLabel: 'Phe Thứ ba',
    shortDesc: 'Chỉ khao khát bị dân làng đưa lên giá treo cổ.',
    abilityDesc: 'Không có kỹ năng ban đêm. Nếu bị biểu quyết treo cổ vào ban ngày, Chán đời chiến thắng ngay lập tức.',
    triggerCondition: 'Chết bởi VILLAGE_LYNCH.',
    actionTiming: 'Ban ngày (bỏ phiếu)',
    usesLimit: 'Nội tại',
    validTargets: 'Không',
    failCondition: 'Bị Sói cắn, đầu độc hoặc bắn sẽ không tính thắng.',
    interactions: 'Ưu tiên chiến thắng cao nhất (số 1).',
    winCondition: 'Bị dân làng treo cổ.',
    usageTip: 'Gieo nghi ngờ vừa đủ khéo léo để dân làng không bỏ qua bạn nhưng Sói cũng không muốn cắn.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 6,
    maxCount: 1,
  },
  serial_killer: {
    id: 'serial_killer',
    name: 'Sát nhân hàng loạt',
    englishName: 'Serial Killer',
    faction: 'SOLO',
    factionLabel: 'Phe Thứ ba',
    shortDesc: 'Mỗi đêm tự tay sát hại 1 người chơi, lưỡi dao xuyên qua khiên Bảo vệ thường.',
    abilityDesc: 'Độc lập săn mồi mỗi đêm. Chống lại cả Sói lẫn Dân để trở thành người sống sót duy nhất. Bảo vệ thường không cản nổi, chỉ Hộ vệ hoặc Phù thủy cứu mới đỡ được.',
    triggerCondition: 'Mỗi đêm khi còn sống.',
    actionTiming: 'Ban đêm',
    usesLimit: '1 nạn nhân / đêm',
    validTargets: '1 người chơi còn sống khác',
    failCondition: 'Bị Hộ vệ hoặc Nước thánh Mục sư ngăn chặn / thanh tẩy.',
    interactions: 'Tiên tri soi ra Không phải Sói, khiến Sát nhân dễ ngụy trang hơn bầy Sói.',
    winCondition: 'Trở thành kẻ sống sót cuối cùng (hoặc cùng Cặp đôi).',
    usageTip: 'Giữ nhịp hạ cả Dân lẫn Sói để hai phe tự tiêu diệt lẫn nhau.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 9,
  },
  piper: {
    id: 'piper',
    name: 'Người thổi sáo',
    englishName: 'Piper',
    faction: 'SOLO',
    factionLabel: 'Phe Thứ ba',
    shortDesc: 'Mỗi đêm thôi miên 2 người; thắng ngay khi tất cả người sống đều bị mê hoặc.',
    abilityDesc: 'Mỗi đêm chọn tối đa 2 người chơi chưa bị thôi miên. Khi không còn ai còn sống (ngoài bản thân) tỉnh táo, Người thổi sáo chiến thắng tức thì.',
    triggerCondition: 'Mỗi đêm khi còn sống.',
    actionTiming: 'Ban đêm',
    usesLimit: '2 mục tiêu / đêm',
    validTargets: '2 người sống khác nhau',
    failCondition: 'Bị treo cổ hoặc Sói cắn trước khi thôi miên xong.',
    interactions: 'Cẩn thận vì người đã bị mê hoặc không được bảo vệ khỏi Sói.',
    winCondition: 'Toàn bộ người sống khác đều đã bị thôi miên.',
    usageTip: 'Ưu tiên thôi miên những người khó chết trước để sớm đạt điều kiện thắng.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 8,
    maxCount: 1,
    nightOrder: 10,
  },
  wild_child: {
    id: 'wild_child',
    name: 'Đứa trẻ hoang dã',
    englishName: 'Wild Child',
    faction: 'SOLO',
    factionLabel: 'Phe Thứ ba (biến đổi)',
    shortDesc: 'Đêm 1 chọn 1 hình mẫu; nếu người đó chết, bạn biến thành Ma sói.',
    abilityDesc: 'Bắt đầu theo phe Dân làng. Nếu Hình mẫu bạn chọn trong Đêm 1 ngã xuống, bạn lập tức biến thành Ma sói và gia nhập đàn Sói.',
    triggerCondition: 'Chọn hình mẫu Đêm 1.',
    actionTiming: 'Đêm 1',
    usesLimit: 'Chọn 1 lần duy nhất',
    validTargets: '1 người chơi còn sống khác',
    failCondition: 'Nếu hình mẫu sống đến cuối trận, bạn thắng cùng phe Dân.',
    interactions: 'Sau khi hóa Sói sẽ xuất hiện trong kênh đàn Sói.',
    winCondition: 'Phe Dân (khi hình mẫu sống) hoặc phe Sói (khi hình mẫu chết).',
    usageTip: 'Chọn người dễ thành mục tiêu nếu muốn hóa Sói, hoặc người cẩn trọng nếu muốn theo Dân.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 2,
  },
  doppelganger: {
    id: 'doppelganger',
    name: 'Kẻ song trùng',
    englishName: 'Doppelganger',
    faction: 'SOLO',
    factionLabel: 'Phe Thứ ba (sao chép)',
    shortDesc: 'Đêm 1 chọn 1 người để sao chép; khi người đó chết, bạn kế thừa nguyên vẹn vai trò của họ.',
    abilityDesc: 'Bí mật gắn số phận với một người chơi vào Đêm 1. Ngay khi người đó rời trận đấu, Kẻ song trùng thừa hưởng đúng vai trò và phe của mục tiêu.',
    triggerCondition: 'Chọn bản sao Đêm 1.',
    actionTiming: 'Đêm 1',
    usesLimit: 'Chọn 1 lần duy nhất',
    validTargets: '1 người chơi còn sống khác',
    failCondition: 'Nếu bản sao sống đến hết trận, bạn tính phe Dân làng.',
    interactions: 'Có thể kế thừa cả Tiên tri, Phù thủy, Sói hay Thợ săn.',
    winCondition: 'Theo vai trò kế thừa được.',
    usageTip: 'Quan sát kỹ bản sao của bạn để chuẩn bị đóng vai ngay khi họ gục ngã.',
    appearsAsWolfToSeer: false,
    isNightWolfPack: false,
    countsAsWolfForWin: false,
    recommendedMinPlayers: 7,
    maxCount: 1,
    nightOrder: 3,
  },
};

export const AVATAR_PRESETS: PlayerAvatar[] = [
  { id: 'crow', label: 'Quạ đen', motif: 'crow', primaryHex: '#1D2233', accentHex: '#7564D8' },
  { id: 'lantern', label: 'Đèn lồng', motif: 'lantern', primaryHex: '#2A221C', accentHex: '#D9B66F' },
  { id: 'moon', label: 'Trăng khuyết', motif: 'moon', primaryHex: '#182136', accentHex: '#C7CEEA' },
  { id: 'rose', label: 'Hồng huyết', motif: 'rose', primaryHex: '#2A1821', accentHex: '#B83D4B' },
  { id: 'stag', label: 'Hươu cổ', motif: 'stag', primaryHex: '#1C2420', accentHex: '#D9B66F' },
  { id: 'chalice', label: 'Chén bạc', motif: 'chalice', primaryHex: '#211C2D', accentHex: '#A78BFA' },
  { id: 'owl', label: 'Cú đêm', motif: 'owl', primaryHex: '#1B2330', accentHex: '#E0C07C' },
  { id: 'key', label: 'Chìa sắt', motif: 'key', primaryHex: '#232026', accentHex: '#B8A07E' },
  { id: 'quill', label: 'Lông vũ', motif: 'quill', primaryHex: '#1B1F2E', accentHex: '#8E7CE6' },
  { id: 'dagger', label: 'Dao găm', motif: 'dagger', primaryHex: '#291B1E', accentHex: '#C94D5C' },
  { id: 'bell', label: 'Chuông cổ', motif: 'bell', primaryHex: '#242019', accentHex: '#D9B66F' },
  { id: 'moth', label: 'Ngài đêm', motif: 'moth', primaryHex: '#1D1A2C', accentHex: '#9C8BF0' },
];

export function buildEmptyRoleCounts(): Record<RoleId, number> {
  return ROLE_IDS.reduce(
    (acc, id) => {
      acc[id] = 0;
      return acc;
    },
    {} as Record<RoleId, number>
  );
}

export const DEFAULT_RULE_CONFIG: RuleConfig = {
  roomName: 'Ngôi làng Sương Mù',
  isPublic: true,
  minPlayers: 4,
  maxPlayers: 16,
  roles: {
    ...buildEmptyRoleCounts(),
    villager: 2,
    seer: 1,
    guard: 1,
    witch: 1,
    werewolf: 1,
  },
  discussionDuration: 75,
  votingDuration: 45,
  nightStepDuration: 24,
  roleRevealDuration: 7,
  announcementDuration: 6,
  noConsecutiveGuard: true,
  guardCanSelfProtect: true,
  witchCanSelfSave: false,
  witchCanUseBothSameNight: false,
  witchSeesVictim: true,
  elderHasTwoLives: true,
  elderLynchDisablesPowers: true,
  littleGirlEnabled: true,
  littleGirlSpotChance: 0.35,
  littleGirlCaughtChance: 0.3,
  wolfCubTriggersDoubleKill: true,
  allowVoteChange: true,
  allowSelfVote: false,
  secretVoting: false,
  revealRoleOnDeath: true,
  tieRule: 'no_lynch',
  aiNarrationEnabled: false,
};

export const ROLE_PRESETS: RolePreset[] = [
  {
    id: 'quick_4',
    name: 'Thử nhanh (4 người)',
    playerCount: 4,
    description: 'Nhanh gọn để kiểm thử hoặc chơi nhóm nhỏ 4 người.',
    roles: { werewolf: 1, seer: 1, guard: 1, villager: 1 },
  },
  {
    id: 'classic_6',
    name: 'Cổ điển (6 người)',
    playerCount: 6,
    description: 'Tiên tri, Bảo vệ và Phù thủy đối đầu Ma sói.',
    roles: { werewolf: 1, seer: 1, guard: 1, witch: 1, villager: 2 },
  },
  {
    id: 'blood_8',
    name: 'Đêm đẫm máu (8 người)',
    playerCount: 8,
    description: '2 Sói, Thợ săn, Cupid, Sát nhân hàng loạt hoặc Chán đời.',
    roles: { werewolf: 2, seer: 1, guard: 1, witch: 1, hunter: 1, cupid: 1, tanner: 1 },
  },
  {
    id: 'expansion_10',
    name: 'Mở rộng Gothic (10 người)',
    playerCount: 10,
    description: 'Trải nghiệm Sói đầu đàn, Hộ vệ, Mục sư, Thám tử và Người thổi sáo.',
    roles: {
      alpha_wolf: 1,
      wolf_cub: 1,
      seer: 1,
      defender: 1,
      priest: 1,
      detective: 1,
      witch: 1,
      elder: 1,
      piper: 1,
      villager: 1,
    },
  },
  {
    id: 'chaos_12',
    name: 'Đại chiến Hắc Ám (12 người)',
    playerCount: 12,
    description: 'Đầy đủ vai trò sâu sắc gồm Sói lớn, Sói nguyền, Sát nhân, Đứa trẻ hoang dã & Kẻ song trùng.',
    roles: {
      werewolf: 1,
      big_bad_wolf: 1,
      white_wolf: 1,
      cursed_wolf: 1,
      serial_killer: 1,
      seer: 1,
      medium: 1,
      defender: 1,
      witch: 1,
      hunter: 1,
      wild_child: 1,
      doppelganger: 1,
    },
  },
];

export function countConfiguredRoles(roles: Record<RoleId, number>): number {
  return ROLE_IDS.reduce((sum, id) => sum + (roles[id] || 0), 0);
}

export function applyPreset(presetId: string): Record<RoleId, number> {
  const counts = buildEmptyRoleCounts();
  const preset = ROLE_PRESETS.find((p) => p.id === presetId);
  if (!preset) return { ...DEFAULT_RULE_CONFIG.roles };
  for (const id of ROLE_IDS) {
    counts[id] = preset.roles[id] ?? 0;
  }
  return counts;
}

export function getDeathCauseLabel(cause: string | null | undefined): string {
  switch (cause) {
    case 'WEREWOLF_ATTACK':
      return 'Bị Ma sói tấn công';
    case 'WHITE_WOLF_ATTACK':
      return 'Bị Sói trắng phản bội';
    case 'BIG_BAD_WOLF_ATTACK':
      return 'Bị Sói lớn xấu xa hạ gục';
    case 'SERIAL_KILLER_ATTACK':
      return 'Bị Sát nhân hàng loạt sát hại';
    case 'PRIEST_HOLY_WATER':
      return 'Bị Nước thánh Mục sư thanh tẩy';
    case 'WITCH_POISON':
      return 'Trúng độc Phù thủy';
    case 'VILLAGE_LYNCH':
      return 'Bị dân làng treo cổ';
    case 'HUNTER_SHOT':
      return 'Trúng đạn Thợ săn';
    case 'LOVER_HEARTBREAK':
      return 'Chết theo người yêu';
    case 'LITTLE_GIRL_CAUGHT':
      return 'Bị Ma sói bắt gặp khi hé mắt';
    case 'JAILER_SHOT':
      return 'Trúng đạn của Kẻ cầm tù';
    default:
      return 'Không rõ nguyên nhân';
  }
}

export function getPhaseLabel(phase: string): string {
  switch (phase) {
    case 'LOBBY':
      return 'Phòng chờ';
    case 'ROLE_REVEAL':
      return 'Tiết lộ vai trò';
    case 'NIGHT':
      return 'Ban đêm';
    case 'DAY_ANNOUNCEMENT':
      return 'Bình minh';
    case 'DISCUSSION':
      return 'Thảo luận';
    case 'VOTING':
      return 'Bỏ phiếu';
    case 'DEFENSE':
      return 'Phản biện cuối';
    case 'VERDICT_VOTE':
      return 'Phán quyết Sống / Chết';
    case 'VOTE_RESULT':
      return 'Kết quả biểu quyết';
    case 'DEATH_RESOLUTION':
      return 'Kỹ năng cuối cùng';
    case 'GAME_OVER':
      return 'Kết thúc trận';
    default:
      return phase;
  }
}

export function getNightStepLabel(step: string | null): string {
  switch (step) {
    case 'CUPID':
      return 'Cupid ghép đôi';
    case 'WILD_CHILD':
      return 'Đứa trẻ hoang dã chọn hình mẫu';
    case 'DOPPELGANGER':
      return 'Kẻ song trùng sao chép';
    case 'WEREWOLF':
      return 'Đàn Sói săn mồi';
    case 'ALPHA_WOLF':
      return 'Sói đầu đàn lây nhiễm';
    case 'BIG_BAD_WOLF':
      return 'Sói lớn xấu xa săn riêng';
    case 'LITTLE_GIRL':
      return 'Cô bé hé mắt';
    case 'WHITE_WOLF':
      return 'Sói trắng phản bội';
    case 'SERIAL_KILLER':
      return 'Sát nhân hàng loạt hành động';
    case 'PIPER':
      return 'Người thổi sáo thôi miên';
    case 'GUARD':
      return 'Bảo vệ dựng khiên';
    case 'DEFENDER':
      return 'Hộ vệ kết giới thép';
    case 'PRIEST':
      return 'Mục sư rảy Nước thánh';
    case 'SEER':
      return 'Tiên tri soi sáng';
    case 'MEDIUM':
      return 'Gọi hồn linh ảnh';
    case 'DETECTIVE':
      return 'Thám tử đối chiếu';
    case 'MOON_MAIDEN':
      return 'Nguyệt nữ phong ấn kỹ năng';
    case 'JAILER':
      return 'Kẻ cầm tù tra hỏi';
    case 'WITCH':
      return 'Phù thủy luyện thuốc';
    default:
      return 'Màn đêm tĩnh mịch';
  }
}

export function getNightStepCallout(step: string | null): string {
  switch (step) {
    case 'CUPID':
      return 'Đến lượt Cupid ơi, ghép đôi một cặp thật đẹp nào!';
    case 'WILD_CHILD':
      return 'Đến lượt Đứa trẻ hoang dã, chọn hình mẫu của mình đi nha!';
    case 'DOPPELGANGER':
      return 'Đến lượt Kẻ song trùng, chọn một người để sao chép nhé!';
    case 'WEREWOLF':
      return 'Đến lượt Ma sói rồi! Cả bầy dậy chọn mục tiêu thôi nào!';
    case 'ALPHA_WOLF':
      return 'Đến lượt Sói đầu đàn, bạn có muốn lây nhiễm ai đêm nay không nè?';
    case 'BIG_BAD_WOLF':
      return 'Đến lượt Sói lớn xấu xa, chọn thêm một nạn nhân nữa nhé!';
    case 'LITTLE_GIRL':
      return 'Đến lượt Cô bé, có dám hé mắt nhìn trộm đàn sói không đây?';
    case 'WHITE_WOLF':
      return 'Đến lượt Sói trắng, đêm nay bạn tính xử lý ai trong bầy nào?';
    case 'SERIAL_KILLER':
      return 'Đến lượt Sát nhân hàng loạt, ra tay lặng lẽ thôi nào!';
    case 'PIPER':
      return 'Đến lượt Người thổi sáo, thổi khúc nhạc thôi miên hai người nhé!';
    case 'GUARD':
      return 'Đến lượt Bảo vệ rồi! Đêm nay bạn muốn che chở cho ai nè?';
    case 'DEFENDER':
      return 'Đến lượt Hộ vệ, dựng lá chắn thép bảo vệ đồng đội nào!';
    case 'PRIEST':
      return 'Đến lượt Mục sư, có muốn rảy nước thánh lên ai không nào?';
    case 'SEER':
      return 'Đến lượt Tiên tri ơi, dậy soi thử xem ai là sói nhé!';
    case 'MEDIUM':
      return 'Đến lượt Gọi hồn, thử trò chuyện với người đã khuất xem sao!';
    case 'DETECTIVE':
      return 'Đến lượt Thám tử, chọn hai người để xem có cùng phe không nè!';
    case 'MOON_MAIDEN':
      return 'Đến lượt Nguyệt nữ, chọn người sẽ mất kỹ năng đêm nay!';
    case 'JAILER':
      return 'Đến lượt Kẻ cầm tù, hãy chọn tù nhân để tra hỏi riêng!';
    case 'WITCH':
      return 'Đến lượt Phù thủy rồi! Cứu người hay tung bình độc đây ta?';
    default:
      return 'Cả làng nghỉ ngơi một chút trước khi bình minh lên nhé!';
  }
}
