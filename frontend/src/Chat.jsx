import { useState, useEffect } from 'react';
import './Chat.css';

export default function Chat(){
    const [messages, setMessages] = useState([]);
    const [content, setContent] = useState('');

    async function updateChatLog(){
        try{
            const res = await fetch('/api/chat');
            const payload = await res.json();
            if (res.ok)
                setMessages(payload['messages']);
        }
        catch(err){
            console.error(err);
        }
    }

    async function handleSend(){
        try{
            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({content})
            });
            if(res.ok){
                setContent('');
                updateChatLog();
            }
        }
        catch(err){
            console.error(err);
        }
    }


    function formatTime(iso) {
        return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }

    useEffect(
        () => {
            updateChatLog();
            const timer = setInterval(updateChatLog, 2000);
            return () => clearInterval(timer);
        }, 
        []
    );

    // Written by Joshua Ye
    // [GenAI Use] Prompt: help me write Chat.css to make the chatbox look a bit nicer
    // [GenAI Use] LLM Output: See 'Chat.css' file. After creating Chat.css, my agent also slightly reformatted the component, adding all instances of 
    // 'className=...', and the corresponding <div/> and <span/> wrappers. It also added the line:                 
    //      {messages.length === 0 && <li className='chat-empty'>No messages yet</li>}
    // None of the core structure was generated using AI.

    // [GenAI Use] Reflection: One further addition the agent made beyond the .css was adding the default chat text 
    // 'No messages yet'. Originally, I was opting to just leave it blank if there were no messages, 
    // but I think this was a good addition by the LLM and makes the UI a bit cleaner.
    // Other than this, as explained in Chat.css, since we weren't taught .css in class, there is not much else to be said. 
    // The purpose was only to make the app visuals consistent, and make it look a bit nicer. If the app was not so lightweight, 
    // there might be more merit to learning .css to have finer control over the exact format and visuals of our app.
    return (
        <div className='chat'>
            <h3>Global chat</h3>
            <ol className='chat-messages'>
                {messages.length === 0 && <li className='chat-empty'>No messages yet</li>}
                {messages.map((m) => (
                    <li key={m.id} className='chat-message'>
                        <span className='chat-username'>{m.username}</span>
                        <span className='chat-content'>{m.content}</span>
                        <time className='chat-time' dateTime={m.createdAt}>
                            {formatTime(m.createdAt)}
                        </time>
                    </li>
                ))}
            </ol>

            <div className='chat-form'>
                <input
                    type='text'
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder='Enter message'
                    maxLength={500}
                />
                <button onClick={handleSend} disabled={!content.trim()}>Send</button>
            </div>
        </div>
    );
}