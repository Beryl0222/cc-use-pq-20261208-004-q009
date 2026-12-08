import type { Glossary, Transcript } from '../schema.js';

export const vocabulary:Glossary={
  version:'craft-demo-1',
  senses:[
    {id:'lacquer',label:'漆料',kind:'material',forms:['大漆','生漆'],positive:['底胎','涂刷'],negative:[],collections:[]},
    {id:'line-motif',label:'边缘纹样',kind:'motif',forms:['压边','壓邊'],positive:['纹样','花边','黑底'],negative:['车边'],collections:['lacquer']},
    {id:'line-sew',label:'压缝工序',kind:'process',forms:['压边'],positive:['针脚','线头','车边'],negative:['纹样'],collections:['textile']},
    {id:'linen',label:'麻线',kind:'material',forms:['麻线','麻線'],positive:[],negative:[],collections:[]},
    {id:'plate',label:'漆盘',kind:'product',forms:['漆盘','漆盤'],positive:[],negative:[],collections:[]},
    {id:'mesh',label:'筛网',kind:'tool',forms:['细筛网','筛网'],positive:[],negative:[],collections:[]},
    {id:'wood',label:'木胎',kind:'material',forms:['木胎'],positive:[],negative:[],collections:[]},
    {id:'dry',label:'晾干',kind:'process',forms:['阴晾','阴乾'],positive:[],negative:[],collections:[]},
    {id:'coat',label:'上第一层',kind:'process',forms:['打底'],positive:[],negative:[],collections:[]},
    {id:'foil',label:'贴银箔',kind:'process',forms:['贴箔'],positive:[],negative:[],collections:[]},
  ],
};
export const examples:Transcript[]=[
  {
    id:'wood-record',title:'木器工坊合成访谈',collection:'lacquer',locale:'mixed',
    turns:[
      {id:'intro',speaker:'阿澄',body:'今天说一款漆盘。漆盘采用大漆。木胎不用麻线。'},
      {id:'reprise',speaker:'小陶',body:'📒阿澄说：「纹样上沿用壓邊。漆盘没有用麻線。」我们先做打底然后阴晾。'},
      {id:'counter',speaker:'阿澄',body:'这次不用麻线，可能用细筛网。现在做贴箔吗？'},
      {id:'unknown',speaker:'小陶',body:'师傅说：“贴箔在旧样上做过”。'},
    ],
  },
  {
    id:'sewing-record',title:'织绣工坊合成访谈',collection:'textile',locale:'zh-Hans',
    turns:[
      {id:'first',speaker:'小陶',body:'这里压边的针脚不能太松。沿边会留麻线。'},
      {id:'quoted',speaker:'阿澄',body:'小陶说：“压边用了麻线”。另一个样品不叫压边。'},
    ],
  },
];
