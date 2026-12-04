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