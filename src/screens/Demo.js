import React, { createContext, useContext, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { routes, runners, ranking, finishDemo, initialDemo } from '../demo';
import { colors as C } from '../theme';
import { Action, Entry, Home, clock, km, s } from './HomeScreen';

const Session = createContext(null);
export function DemoProvider({children,exit}) {
  const [data,set] = useState(initialDemo);
  const [race,update] = useState(null);
  const choose=(navigation,route,opponent=runners[0])=>{
    if(!race || race.finished) {
      set(old=>({...old,route,opponent}));
      update(null);
    }
    navigation.navigate('Run');
  };
  return <Session.Provider value={{data,set,race,update,exit,choose}}>{children}</Session.Provider>;
}

export function DemoHome({navigation}) {
  const {data,choose,race}=useContext(Session);
  return <Home name="Younes" runs={data.runs} demo={data} navigation={navigation}
    busy={race && !race.finished} onCourse={i=>choose(navigation,i)}
    challenge={data.unread && {user:{username:runners[0]},course:{name:routes[0].title}}}/>;
}

export function DemoFriends({navigation}) {
  const {data,set,choose}=useContext(Session);
  const focused=useIsFocused();
  useEffect(()=>{if(focused)set(old=>({...old,unread:false}));},[focused,set]);
  return <ScrollView contentContainerStyle={s.page}>
    <Text style={s.kicker}>ACTIVITÉ SIMULÉE</Text>
    <View style={s.card}>
      <Text style={s.section}>Lina a battu ton ghost de 26 s</Text>
      <Text style={s.detail}>{routes[0].title} · 24:18 contre 24:44</Text>
      <Action title="Prendre ma revanche" onPress={()=>choose(navigation,0)}/>
    </View>
    <Text style={s.section}>Mes amis · {runners.length}</Text>
    {ranking(data).filter(r=>!r.me).map(r=><Entry key={r.name} title={r.name} detail={routes[data.route].title}
      value={'Défier · '+clock(r.seconds)} onPress={()=>choose(navigation,data.route,r.name)}/>)}
  </ScrollView>;
}

export function DemoRanking({navigation}) {
  const {data,choose}=useContext(Session);
  return <ScrollView contentContainerStyle={s.page}>
    <Text style={s.kicker}>CLASSEMENT DÉMO</Text>
    <Text style={s.title}>{routes[data.route].title}</Text>
    <Text style={s.detail}>Meilleur temps sur ce parcours. Touche un ami pour défier son ghost.</Text>
    {ranking(data).map((r,i)=><Entry key={r.name} active={r.me} title={'#'+(i+1)+'   '+r.name}
      value={clock(r.seconds)} onPress={r.me?undefined:()=>choose(navigation,data.route,r.name)}/>)}
  </ScrollView>;
}

export function DemoProfile() {
  const {data,exit}=useContext(Session);
  return <ScrollView contentContainerStyle={s.page}>
    <Text style={s.kicker}>PROFIL DE DÉMONSTRATION</Text>
    <Text style={s.title}>Younes · {data.elo} ELO</Text>
    <Text style={s.number}>{data.runs.length} courses   ·   {km(data.runs.reduce((a,r)=>a+r.distanceM,0)/1000)} km   ·   8 amis</Text>
    <Text style={s.detail}>Les données sont fictives. Quitter efface uniquement cette simulation.</Text>
    <Action title="Quitter la démo" secondary onPress={exit}/>
    <Text style={s.section}>Historique</Text>
    {data.runs.map(r=><Entry key={r.id} title={r.title} detail={new Date(r.startedAt).toLocaleDateString('fr-FR')+' · '+km(r.distanceM/1000)+' km'} value={clock(r.durationMs/1000)}/>)}
  </ScrollView>;
}

// A local schematic route, independent of map tiles and device GPS.
const paths=[
  [[12,80],[6,47],[36,9],[56,20],[49,48],[86,19],[95,45],[70,89],[40,68],[25,91]],
  [[6,89],[21,75],[24,54],[41,65],[57,46],[55,26],[77,39],[94,10]],
  [[8,80],[34,89],[54,67],[24,49],[12,21],[49,9],[85,32],[67,54],[94,81]],
];
function Track({route,player,ghost}) {
  const [w,width]=useState(0);
  const pts=paths[route].map(([x,y])=>[x*w/100,y*1.7]);
  const marker=(fraction,color,size)=>{
    const t=Math.min(1,fraction)*(pts.length-1);
    const i=Math.min(Math.floor(t),pts.length-2);
    const [left,top]=pts[i].map((x,j)=>x+(pts[i+1][j]-x)*(t-i)-size/2);
    return <View style={{position:'absolute',top,left,width:size,height:size,borderRadius:size,backgroundColor:color,borderWidth:2,borderColor:C.background}}/>;
  };
  return <View onLayout={e=>width(e.nativeEvent.layout.width)} style={{height:170,backgroundColor:C.selected,borderRadius:18,overflow:'hidden'}}>
    {pts.slice(1).map(([x,y],i)=>{
      const [a,b]=pts[i],len=Math.hypot(x-a,y-b);
      return <View key={i} style={{position:'absolute',backgroundColor:i<player*(pts.length-1)?C.accent:'#497779',
        left:(x+a-len)/2,top:(y+b)/2-2,width:len,height:4,borderRadius:2,transform:[{rotate:Math.atan2(y-b,x-a)+'rad'}]}}/>;
    })}
    {marker(1,C.warning,14)}{marker(ghost,C.text,22)}{marker(player,C.accent,14)}
  </View>;
}

export function DemoRun({navigation}) {
  const {data,set,race,update}=useContext(Session);
  const focused=useIsFocused();
  const route=routes[data.route];
  const target=ranking(data).find(r=>r.name===data.opponent).seconds;
  const {elapsed=0,progress=0,paused=false,finished=false,speed=1}=race||{};
  useEffect(()=>{
    if(!focused || !race || paused || finished)return;
    const timer=setTimeout(()=>{
      const step=Math.min(target/200,(1-progress)*target/speed);
      const time=elapsed+step;
      const next=Math.min(1,progress+speed*step/target);
      const done=next>=0.999999;
      if(done)set(old=>finishDemo({...old,opponent:data.opponent},Math.round(time),target));
      update({...race,elapsed:time,progress:next,finished:done});
    },100);
    return ()=>clearTimeout(timer);
  },[race,focused,target]);
  const delta=Math.round(elapsed-progress*target);
  const changeSpeed=value=>update(old=>({...old,speed:value}));
  return <ScrollView contentContainerStyle={s.page}>
    <Text style={s.kicker}>GPS SIMULÉ   /   DÉMO ACCÉLÉRÉE</Text>
    <Text style={s.title}>{route.title}</Text>
    <View style={s.row}>
      <Text style={s.number}>● Toi</Text><Text style={s.name}>○ {data.opponent}</Text>
      <Text style={[s.detail,{flex:1,textAlign:'right'}]}>{clock(target)} · {route.km} km</Text>
    </View>
    <Track route={data.route} player={progress} ghost={elapsed/target}/>
    {race ? <>
      <View style={s.card}>
        <Text style={s.kicker}>{finished ? (delta<0?'VICTOIRE':delta>0?'DÉFAITE':'ÉGALITÉ') : paused?'EN PAUSE':'ÉCART AU GHOST'}</Text>
        <Text style={s.big}>{delta>0?'+':''}{delta} s</Text>
        <Text style={s.name}>{km(progress*route.km)} km   ·   {clock(Math.round(elapsed))} {finished ? ' · '+data.elo+' ELO' : ''}</Text>
        <View style={s.track}><View style={[s.fill,{width:progress*100+'%'}]}/></View>
      </View>
      {finished ? <>
        <Action title="Rejouer le duel" onPress={()=>update({})}/>
        <Action secondary title="Voir le classement" onPress={()=>navigation.navigate('Classement')}/>
      </> : <>
        <Text style={s.detail}>Vitesse relative au ghost</Text>
        <View style={s.row}>{[0.8,1,1.2].map(n=><Pressable key={n} onPress={()=>changeSpeed(n)}
          style={{flex:1,paddingVertical:14,alignItems:'center',borderRadius:18,backgroundColor:speed===n?C.accent:C.surface}}>
          <Text style={{fontWeight:'800',color:speed===n?C.background:C.text}}>{Math.round(n*100)} %</Text>
        </Pressable>)}</View>
        <Action title={paused?'Reprendre':'Pause'} onPress={()=>update({...race,paused:!paused})}/>
        <Action title="Abandonner la simulation" secondary onPress={()=>update(null)}/>
      </>}
    </> : <>
      <Text style={s.detail}>Duel de 20 secondes environ. Accélère pour dépasser le ghost. Aucun déplacement nécessaire.</Text>
      <Action title="Lancer la simulation" icon="play" onPress={()=>update({})}/>
    </>}
    {(!race||finished) && routes.map((r,i)=><Entry key={i} active={i===data.route} title={r.title} value={r.km+' km'} onPress={()=>{set({...data,route:i,opponent:runners[0]});update(null);}}/>)}
  </ScrollView>;
}

export function DemoBadge({children}) {
  const {data}=useContext(Session);
  return children(data.unread ? 1 : undefined);
}